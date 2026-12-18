package com.example.vault;

import com.example.vault.crypto.TransportContext;
import com.example.vault.domain.Environment;
import com.example.vault.repository.SecretRepository;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.context.annotation.Import;
import org.springframework.test.web.servlet.MockMvc;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
// Spring Boot turns metrics exporters off in tests; /actuator/prometheus is tested here.
@org.springframework.boot.test.autoconfigure.actuate.observability.AutoConfigureObservability(tracing = false)
@Import(TestcontainersConfig.class)
class VaultFlowTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper mapper;
    @Autowired SecretRepository secretRepository;

    private String login() throws Exception {
        String body = mvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON)
                        .content(loginBody("admin", "Admin@123")))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        return "Bearer " + mapper.readTree(body).get("token").asText();
    }

    private String loginBody(String username, String password) throws Exception {
        var payload = new TransportTestClient(mvc, mapper).seal(TransportContext.login(username), Map.of("password", password));
        return mapper.writeValueAsString(Map.of("username", username, "password", payload));
    }

    @Test
    void devLoginIsOffWithoutTheDevProfile() throws Exception {
        mvc.perform(get("/api/auth/dev-login")).andExpect(status().isOk()).andExpect(jsonPath("$.enabled").value(false));
        mvc.perform(post("/api/auth/dev-login")).andExpect(status().isNotFound());
    }

    @Test
    void healthProbesAreOpenWithoutLogin() throws Exception {
        mvc.perform(get("/actuator/health")).andExpect(status().isOk());
        mvc.perform(get("/actuator/health/liveness")).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("UP"));
        mvc.perform(get("/actuator/health/readiness")).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("UP"));
    }

    @Test
    void prometheusMetricsAreOpenOverHttpButNothingElseIs() throws Exception {
        // Plain HTTP (MockMvc's default), no login: what the monitoring stack's Prometheus sends.
        mvc.perform(get("/actuator/prometheus")).andExpect(status().isOk())
                .andExpect(content().string(org.hamcrest.Matchers.containsString("jvm_memory_used_bytes")));
        mvc.perform(get("/actuator/env")).andExpect(status().is4xxClientError());
        mvc.perform(get("/actuator/metrics")).andExpect(status().is4xxClientError());
    }

    @Test
    void adminUiIsServedWithSpaFallbackAndSecurityHeaders() throws Exception {
        // src/test/resources/static stands in for the built UI that the Dockerfile copies in.
        // "/" is Spring Boot's welcome page: a forward to index.html (MockMvc does not follow forwards).
        mvc.perform(get("/")).andExpect(status().isOk()).andExpect(forwardedUrl("index.html"));
        for (String path : new String[] {"/apps/1", "/audit", "/login"}) {
            mvc.perform(get(path)).andExpect(status().isOk())
                    .andExpect(content().string(org.hamcrest.Matchers.containsString("Vault Manager test UI")))
                    .andExpect(header().string("Cache-Control", "no-cache"))
                    .andExpect(header().string("X-Frame-Options", "DENY"))
                    .andExpect(header().exists("Content-Security-Policy"));
        }
        mvc.perform(get("/assets/app-test.js")).andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", org.hamcrest.Matchers.containsString("immutable")));
        mvc.perform(get("/assets/missing.js")).andExpect(status().isNotFound());
        mvc.perform(get("/favicon-missing.ico")).andExpect(status().isNotFound());
        // API paths never fall back to the UI.
        mvc.perform(get("/api/admin/nope")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/admin/nope").header("Authorization", login())).andExpect(status().isNotFound());
    }

    @Test
    void wrongAdminPasswordIsRejected() throws Exception {
        mvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON)
                        .content(loginBody("admin", "nope")))
                .andExpect(status().isUnauthorized());
        mvc.perform(get("/api/admin/applications")).andExpect(status().isUnauthorized());
    }

    @Test
    void adminCanWriteButNeverReadSecretValues() throws Exception {
        String token = login();
        String list = mvc.perform(get("/api/admin/applications").header("Authorization", token))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        long appId = mapper.readTree(list).get(0).get("id").asLong();

        var payload = new TransportTestClient(mvc, mapper)
                .seal(TransportContext.secretUpdate(appId, Environment.DEV, "DB_PASSWORD"), Map.of("value", "rotated-value"));
        mvc.perform(put("/api/admin/applications/" + appId + "/envs/dev/secrets/DB_PASSWORD")
                        .header("Authorization", token).contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of("value", payload))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.version").value(2))
                .andExpect(jsonPath("$.value").doesNotExist());

        String secrets = mvc.perform(get("/api/admin/applications/" + appId + "/envs/dev/secrets").header("Authorization", token))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertThat(secrets).contains("DB_PASSWORD").doesNotContain("rotated-value").doesNotContain("dummy-dev");

        // stored value is encrypted, not plain text
        assertThat(secretRepository.findAll()).allSatisfy(s -> assertThat(s.getEncryptedValue()).doesNotContain("dummy"));

        // client reads the new value
        mvc.perform(get("/api/v1/secrets/DB_PASSWORD")
                        .header("X-Vault-Client-Id", "order-service-dev")
                        .header("X-Vault-Client-Secret", "dummy-dev-client-secret"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.value").value("rotated-value"));
    }

    @Test
    void clientCredentialsAreScopedToTheirEnvironment() throws Exception {
        String body = mvc.perform(get("/api/v1/secrets").param("keys", "DB_URL,NOT_THERE")
                        .with(r -> { r.addHeader("Authorization", "Basic " + java.util.Base64.getEncoder()
                                .encodeToString("order-service-qa:dummy-qa-client-secret".getBytes())); return r; }))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        JsonNode json = mapper.readTree(body);
        assertThat(json.get("environment").asText()).isEqualTo("qa");
        assertThat(json.get("secrets").get("DB_URL").asText()).contains("qa-db");
        assertThat(json.get("missing").get(0).asText()).isEqualTo("NOT_THERE");

        mvc.perform(get("/api/v1/secrets")
                        .header("X-Vault-Client-Id", "order-service-qa")
                        .header("X-Vault-Client-Secret", "wrong"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void generatedCredentialWorksAndAdminTokenCannotReadClientApi() throws Exception {
        String token = login();
        String list = mvc.perform(get("/api/admin/applications").header("Authorization", token))
                .andReturn().getResponse().getContentAsString();
        long appId = mapper.readTree(list).get(0).get("id").asLong();
        String created = mvc.perform(post("/api/admin/applications/" + appId + "/envs/prod/credentials")
                        .header("Authorization", token).contentType(MediaType.APPLICATION_JSON).content("{\"label\":\"ci\"}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        JsonNode cred = mapper.readTree(created);

        mvc.perform(get("/api/v1/secrets")
                        .header("X-Vault-Client-Id", cred.get("clientId").asText())
                        .header("X-Vault-Client-Secret", cred.get("clientSecret").asText()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.environment").value("prod"))
                .andExpect(jsonPath("$.secrets.DB_USERNAME").value("orders_prod"));

        mvc.perform(get("/api/v1/secrets").header("Authorization", token)).andExpect(status().isUnauthorized());
    }

    @Test
    void auditLogIsPagedAndFiltered() throws Exception {
        String token = login();
        login();
        mvc.perform(get("/api/v1/secrets/DB_URL")
                        .header("X-Vault-Client-Id", "order-service-qa")
                        .header("X-Vault-Client-Secret", "dummy-qa-client-secret"))
                .andExpect(status().isOk());

        String first = mvc.perform(get("/api/admin/audit/page?page=0&size=2").header("Authorization", token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(2))
                .andExpect(jsonPath("$.size").value(2))
                .andExpect(jsonPath("$.actions").isArray())
                .andReturn().getResponse().getContentAsString();
        JsonNode page0 = mapper.readTree(first);
        assertThat(page0.get("totalItems").asLong()).isGreaterThanOrEqualTo(3);
        assertThat(page0.get("totalPages").asInt()).isGreaterThanOrEqualTo(2);
        // newest first
        assertThat(page0.get("items").get(0).get("timestamp").asText())
                .isGreaterThanOrEqualTo(page0.get("items").get(1).get("timestamp").asText());

        // the second page continues where the first ended
        JsonNode page1 = mapper.readTree(mvc.perform(get("/api/admin/audit/page?page=1&size=2").header("Authorization", token))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        assertThat(page1.get("items").get(0).get("id").asLong())
                .isNotIn(page0.get("items").get(0).get("id").asLong(), page0.get("items").get(1).get("id").asLong());

        // order=asc: oldest first, so its first event is the last one of the newest-first list
        JsonNode oldest = mapper.readTree(mvc.perform(get("/api/admin/audit/page?order=asc&size=100").header("Authorization", token))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        JsonNode newest = mapper.readTree(mvc.perform(get("/api/admin/audit/page?size=100").header("Authorization", token))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        assertThat(oldest.get("items").get(0).get("timestamp").asText())
                .isLessThanOrEqualTo(oldest.get("items").get(1).get("timestamp").asText());
        assertThat(oldest.get("items").get(0).get("id").asLong())
                .isEqualTo(newest.get("items").get(newest.get("items").size() - 1).get("id").asLong());

        // filters
        JsonNode clientQa = mapper.readTree(mvc.perform(get("/api/admin/audit/page?actorType=client&env=qa&size=100")
                        .header("Authorization", token))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        assertThat(clientQa.get("items")).isNotEmpty().allSatisfy(e -> {
            assertThat(e.get("actorType").asText()).isEqualTo("CLIENT");
            assertThat(e.get("environment").asText()).isEqualTo("qa");
        });
        JsonNode search = mapper.readTree(mvc.perform(get("/api/admin/audit/page?q=ORDER-SERVICE-QA")
                        .header("Authorization", token))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        assertThat(search.get("items")).isNotEmpty()
                .allSatisfy(e -> assertThat(e.toString().toLowerCase()).contains("order-service-qa"));
        mvc.perform(get("/api/admin/audit/page?action=LOGIN").header("Authorization", token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].action").value("LOGIN"));

        // the page size is capped, and bad input is rejected
        mvc.perform(get("/api/admin/audit/page?size=5000").header("Authorization", token))
                .andExpect(status().isOk()).andExpect(jsonPath("$.size").value(100));
        mvc.perform(get("/api/admin/audit/page?env=staging").header("Authorization", token))
                .andExpect(status().isBadRequest());
        mvc.perform(get("/api/admin/audit/page")).andExpect(status().isUnauthorized());
    }
}
