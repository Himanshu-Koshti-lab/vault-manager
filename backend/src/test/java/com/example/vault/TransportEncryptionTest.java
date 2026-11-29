package com.example.vault;

import com.example.vault.crypto.TransportContext;
import com.example.vault.domain.Environment;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;

import java.util.HashMap;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** Attack scenarios for the in-browser encryption of passwords and secret values. */
@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfig.class)
class TransportEncryptionTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper mapper;
    @Autowired JdbcTemplate jdbc;

    TransportTestClient client;
    String token;
    long appId;

    @BeforeEach
    void setUp() throws Exception {
        client = new TransportTestClient(mvc, mapper);
        var pw = client.seal(TransportContext.login("admin"), Map.of("password", "Admin@123"));
        String body = mvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of("username", "admin", "password", pw))))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        token = "Bearer " + mapper.readTree(body).get("token").asText();
        appId = mapper.readTree(mvc.perform(get("/api/admin/applications").header("Authorization", token))
                .andReturn().getResponse().getContentAsString()).get(0).get("id").asLong();
    }

    private String secretUrl(String env, String key) {
        return "/api/admin/applications/" + appId + "/envs/" + env + "/secrets/" + key;
    }

    private String clientRead(String env, String key) throws Exception {
        String body = mvc.perform(get("/api/v1/secrets/" + key)
                        .header("X-Vault-Client-Id", "order-service-" + env)
                        .header("X-Vault-Client-Secret", "dummy-" + env + "-client-secret"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        return mapper.readTree(body).get("value").asText();
    }

    @Test
    void transportKeyEndpointIsPublicAndNotCacheable() throws Exception {
        mvc.perform(get("/api/auth/transport-key"))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.algorithm").value("RSA-OAEP-256+A256GCM"))
                .andExpect(jsonPath("$.publicKey").isNotEmpty())
                .andExpect(jsonPath("$.nonce").isNotEmpty());
    }

    @Test
    void requestBodyNeverContainsThePlainValue() throws Exception {
        var payload = client.seal(TransportContext.secretUpdate(appId, Environment.QA, "PAYMENT_API_KEY"),
                Map.of("value", "pk_qa_super_secret_new"));
        String body = mapper.writeValueAsString(Map.of("value", payload));
        assertThat(body).doesNotContain("pk_qa_super_secret_new");

        mvc.perform(put(secretUrl("qa", "PAYMENT_API_KEY")).header("Authorization", token)
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk());
        assertThat(clientRead("qa", "PAYMENT_API_KEY")).isEqualTo("pk_qa_super_secret_new");
    }

    @Test
    void plainTextValuesAndPasswordsAreRejected() throws Exception {
        mvc.perform(put(secretUrl("dev", "DB_URL")).header("Authorization", token)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"value\":\"plain-text\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("MALFORMED_REQUEST"));
        mvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"admin\",\"password\":\"Admin@123\"}"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void capturedRequestCannotBeReplayed() throws Exception {
        var payload = client.seal(TransportContext.secretUpdate(appId, Environment.DEV, "JWT_SIGNING_KEY"),
                Map.of("value", "first-value"));
        String body = mapper.writeValueAsString(Map.of("value", payload));
        mvc.perform(put(secretUrl("dev", "JWT_SIGNING_KEY")).header("Authorization", token)
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk());

        // Someone changes it afterwards...
        var later = client.seal(TransportContext.secretUpdate(appId, Environment.DEV, "JWT_SIGNING_KEY"),
                Map.of("value", "second-value"));
        mvc.perform(put(secretUrl("dev", "JWT_SIGNING_KEY")).header("Authorization", token)
                        .contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsString(Map.of("value", later))))
                .andExpect(status().isOk());

        // ...and an attacker replays the captured first request to roll it back: refused.
        mvc.perform(put(secretUrl("dev", "JWT_SIGNING_KEY")).header("Authorization", token)
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("TRANSPORT_NONCE_REJECTED"));
        assertThat(clientRead("dev", "JWT_SIGNING_KEY")).isEqualTo("second-value");
    }

    @Test
    void payloadForOneTargetCannotBeUsedOnAnother() throws Exception {
        // Encrypted for DEV DB_PASSWORD, sent to PROD DB_PASSWORD.
        var payload = client.seal(TransportContext.secretUpdate(appId, Environment.DEV, "DB_PASSWORD"),
                Map.of("value", "attacker-value"));
        mvc.perform(put(secretUrl("prod", "DB_PASSWORD")).header("Authorization", token)
                        .contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsString(Map.of("value", payload))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("TRANSPORT_DECRYPT_FAILED"));
        assertThat(clientRead("prod", "DB_PASSWORD")).isNotEqualTo("attacker-value");
    }

    @Test
    void tamperedCiphertextIsRejected() throws Exception {
        var payload = new HashMap<>(client.seal(TransportContext.secretUpdate(appId, Environment.DEV, "DB_URL"),
                Map.of("value", "jdbc:postgresql://x/y")));
        byte[] ct = java.util.Base64.getDecoder().decode(payload.get("ciphertext"));
        ct[0] ^= 1;
        payload.put("ciphertext", java.util.Base64.getEncoder().encodeToString(ct));
        mvc.perform(put(secretUrl("dev", "DB_URL")).header("Authorization", token)
                        .contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsString(Map.of("value", payload))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("TRANSPORT_DECRYPT_FAILED"));
    }

    @Test
    void unknownKeyIdAsksClientToRefetch() throws Exception {
        var payload = new HashMap<>(client.seal(TransportContext.secretUpdate(appId, Environment.DEV, "DB_URL"),
                Map.of("value", "v")));
        payload.put("keyId", "tk_does_not_exist");
        mvc.perform(put(secretUrl("dev", "DB_URL")).header("Authorization", token)
                        .contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsString(Map.of("value", payload))))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("TRANSPORT_KEY_UNKNOWN"));
    }

    @Test
    void forgedNonceIsRejected() throws Exception {
        JsonNode key = mapper.readTree(mvc.perform(get("/api/auth/transport-key")).andReturn().getResponse().getContentAsString());
        String[] parts = key.get("nonce").asText().split("\\.");
        long farFuture = java.time.Instant.now().plusSeconds(86400 * 365).getEpochSecond();
        String forged = parts[0] + "." + farFuture + "." + parts[2]; // extend expiry without the HMAC key
        var forgedKey = ((com.fasterxml.jackson.databind.node.ObjectNode) key.deepCopy()).put("nonce", forged);
        var payload = client.seal(forgedKey, TransportContext.secretUpdate(appId, Environment.DEV, "DB_URL"), Map.of("value", "v"));
        mvc.perform(put(secretUrl("dev", "DB_URL")).header("Authorization", token)
                        .contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsString(Map.of("value", payload))))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("TRANSPORT_NONCE_REJECTED"));
    }

    @Test
    void privateKeyIsStoredEncrypted() {
        var rows = jdbc.queryForList("select key_id, encrypted_private_key from transport_keys");
        assertThat(rows).isNotEmpty();
        // A PKCS#8 RSA key in base64 starts with "MII"; the stored value is AES-GCM ciphertext instead.
        assertThat(rows).allSatisfy(r -> assertThat((String) r.get("encrypted_private_key")).doesNotStartWith("MII"));
    }

    @Test
    void changePasswordUsesEncryptedPayloadAndValidatesLength() throws Exception {
        var tooShort = client.seal(TransportContext.changePassword("admin"),
                Map.of("currentPassword", "Admin@123", "newPassword", "short"));
        mvc.perform(post("/api/auth/change-password").header("Authorization", token)
                        .contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsString(Map.of("passwords", tooShort))))
                .andExpect(status().isBadRequest());

        var wrongCurrent = client.seal(TransportContext.changePassword("admin"),
                Map.of("currentPassword", "wrong", "newPassword", "Another@1234"));
        mvc.perform(post("/api/auth/change-password").header("Authorization", token)
                        .contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsString(Map.of("passwords", wrongCurrent))))
                .andExpect(status().isBadRequest());
    }
}
