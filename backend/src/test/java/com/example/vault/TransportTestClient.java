package com.example.vault;

import com.example.vault.crypto.TransportCryptoService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.test.web.servlet.MockMvc;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.OAEPParameterSpec;
import javax.crypto.spec.PSource;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.security.spec.MGF1ParameterSpec;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Map;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

/** Builds encrypted payloads exactly like the browser does (frontend/src/transportCrypto.js). */
class TransportTestClient {
    private final MockMvc mvc;
    private final ObjectMapper mapper;

    TransportTestClient(MockMvc mvc, ObjectMapper mapper) {
        this.mvc = mvc;
        this.mapper = mapper;
    }

    /** Returns the payload as a JSON object node ready to embed in a request body. */
    Map<String, String> seal(String context, Map<String, String> fields) throws Exception {
        JsonNode key = mapper.readTree(mvc.perform(get("/api/auth/transport-key")).andReturn().getResponse().getContentAsString());
        return seal(key, context, fields);
    }

    Map<String, String> seal(JsonNode key, String context, Map<String, String> fields) throws Exception {
        Map<String, String> plain = new LinkedHashMap<>(fields);
        plain.put("nonce", key.get("nonce").asText());

        KeyGenerator kg = KeyGenerator.getInstance("AES");
        kg.init(256);
        SecretKey aes = kg.generateKey();
        byte[] iv = new byte[12];
        new SecureRandom().nextBytes(iv);
        Cipher gcm = Cipher.getInstance("AES/GCM/NoPadding");
        gcm.init(Cipher.ENCRYPT_MODE, aes, new GCMParameterSpec(128, iv));
        gcm.updateAAD(context.getBytes(StandardCharsets.UTF_8));
        byte[] ct = gcm.doFinal(mapper.writeValueAsBytes(plain));

        Cipher rsa = Cipher.getInstance("RSA/ECB/OAEPPadding");
        rsa.init(Cipher.ENCRYPT_MODE, TransportCryptoService.parsePublicKey(key.get("publicKey").asText()),
                new OAEPParameterSpec("SHA-256", "MGF1", MGF1ParameterSpec.SHA256, PSource.PSpecified.DEFAULT));
        byte[] ek = rsa.doFinal(aes.getEncoded());

        Base64.Encoder b64 = Base64.getEncoder();
        Map<String, String> payload = new LinkedHashMap<>();
        payload.put("keyId", key.get("keyId").asText());
        payload.put("encryptedKey", b64.encodeToString(ek));
        payload.put("iv", b64.encodeToString(iv));
        payload.put("ciphertext", b64.encodeToString(ct));
        return payload;
    }
}
