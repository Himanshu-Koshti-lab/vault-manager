package com.example.vault;

import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.util.Base64;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** Kubernetes sign-in against a stand-in for the TokenReview API. */
@SpringBootTest(properties = {"vault.kubernetes.enabled=true", "vault.kubernetes.token-file=", "vault.kubernetes.ca-file=", "vault.dev-login=true"})
@AutoConfigureMockMvc
@Import(TestcontainersConfig.class)
class KubernetesAccessTest {
    static final HttpServer API = startApi();
    static final AtomicInteger REVIEWS = new AtomicInteger();
    static volatile int apiStatus = 201;
    static volatile String apiAudience = "vault-manager";

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper mapper;

    /** Accepts tokens whose signature part is "good" and answers with the "sub" claim, as Kubernetes does. */
    static HttpServer startApi() {
        try {
            HttpServer s = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
            ObjectMapper json = new ObjectMapper();
            s.createContext("/apis/authentication.k8s.io/v1/tokenreviews", ex -> {
                REVIEWS.incrementAndGet();
                String[] token = json.readTree(ex.getRequestBody().readAllBytes()).at("/spec/token").asString().split("\\.");
                String sub = json.readTree(Base64.getUrlDecoder().decode(token[1])).get("sub").asString();
                byte[] out = (token[2].equals("good")
                        ? "{\"status\":{\"authenticated\":true,\"audiences\":[\"" + apiAudience + "\"],\"user\":{\"username\":\"" + sub + "\"}}}"
                        : "{\"status\":{\"error\":\"invalid bearer token\"}}").getBytes();
                // Like `kubectl proxy`, refuse a connection upgrade.
                ex.sendResponseHeaders(ex.getRequestHeaders().containsKey("Upgrade") ? 500 : apiStatus, out.length);
                ex.getResponseBody().write(out);
                ex.close();
            });
            s.start();
            return s;
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    @DynamicPropertySource
    static void api(DynamicPropertyRegistry r) {
        r.add("vault.kubernetes.api-url", () -> "http://127.0.0.1:" + API.getAddress().getPort());
    }

    @AfterAll
    static void stop() { API.stop(0); }

    @BeforeEach
    void reset() { apiStatus = 201; apiAudience = "vault-manager"; }

    static String token(String sub, String aud, String signature) {
        var b64 = Base64.getUrlEncoder().withoutPadding();
        return b64.encodeToString("{\"alg\":\"RS256\"}".getBytes()) + "."
                + b64.encodeToString(("{\"aud\":[\"" + aud + "\"],\"sub\":\"" + sub + "\"}").getBytes()) + "." + signature;
    }

    static String pod(String ns, String sa) { return token("system:serviceaccount:" + ns + ":" + sa, "vault-manager", "good"); }

    ResultActions read(String token) throws Exception {
        return mvc.perform(get("/api/v1/secrets").param("keys", "DB_URL,NOPE").header("Authorization", "Bearer " + token));
    }

    String admin() throws Exception {
        return "Bearer " + json(mvc.perform(post("/api/auth/dev-login")).andExpect(status().isOk())).get("token").asString();
    }

    JsonNode json(ResultActions r) throws Exception { return mapper.readTree(r.andReturn().getResponse().getContentAsString()); }

    long demoApp(String admin) throws Exception {
        return json(mvc.perform(get("/api/admin/applications").header("Authorization", admin))).get(0).get("id").asLong();
    }

    ResultActions addRule(String admin, long app, String env, String ns, String sa) throws Exception {
        return mvc.perform(post("/api/admin/applications/" + app + "/envs/" + env + "/kubernetes-access").header("Authorization", admin)
                .contentType(MediaType.APPLICATION_JSON).content("{\"namespace\":\"" + ns + "\",\"serviceAccount\":\"" + sa + "\"}"));
    }

    @Test
    void aPodReadsOnlyTheApplicationAndEnvironmentOfItsRule() throws Exception {
        String admin = admin();
        long app = demoApp(admin);
        read(pod("shop", "orders")).andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("KUBERNETES_ACCESS_DENIED"))
                .andExpect(jsonPath("$.message", containsString("shop/orders")));

        long rule = json(addRule(admin, app, "qa", "shop", "orders").andExpect(status().isCreated())).get("id").asLong();
        read(pod("shop", "orders")).andExpect(status().isOk())
                .andExpect(jsonPath("$.environment").value("qa"))
                .andExpect(jsonPath("$.secrets.DB_URL", containsString("qa-db")))
                .andExpect(jsonPath("$.missing[0]").value("NOPE"));
        // The same name in another namespace is somebody else.
        read(pod("other", "orders")).andExpect(status().isForbidden());

        String audit = mvc.perform(get("/api/admin/audit").header("Authorization", admin)).andReturn().getResponse().getContentAsString();
        assertThat(audit).contains("K8S_AUTH_FAILED", "K8S_ACCESS_CREATED", "SECRETS_READ", "shop/orders");

        String rulePath = "/api/admin/applications/" + app + "/kubernetes-access/" + rule;
        mvc.perform(patch(rulePath).header("Authorization", admin).contentType(MediaType.APPLICATION_JSON).content("{\"enabled\":false}"))
                .andExpect(status().isNoContent());
        read(pod("shop", "orders")).andExpect(status().isForbidden());
        mvc.perform(delete(rulePath).header("Authorization", admin)).andExpect(status().isNoContent());
        mvc.perform(delete(rulePath).header("Authorization", admin)).andExpect(status().isNotFound());
    }

    @Test
    void tokensKubernetesRefusesOrMeantForSomethingElseAreRejected() throws Exception {
        addRule(admin(), demoApp(admin()), "dev", "shop", "refused").andExpect(status().isCreated());
        String sub = "system:serviceaccount:shop:refused";
        read(token(sub, "vault-manager", "forged")).andExpect(status().isUnauthorized());

        int before = REVIEWS.get();
        read(token(sub, "https://kubernetes.default.svc", "good")).andExpect(status().isUnauthorized());
        read("not-a-jwt").andExpect(status().isUnauthorized());
        assertThat(REVIEWS.get()).as("hopeless tokens are not sent to Kubernetes").isEqualTo(before);

        // Kubernetes confirms the token, but not for our audience.
        apiAudience = "something-else";
        read(pod("shop", "refused")).andExpect(status().isUnauthorized());
        // A person's token is not a ServiceAccount.
        apiAudience = "vault-manager";
        read(token("jane", "vault-manager", "good")).andExpect(status().isUnauthorized());
        // A pod token is no admin session.
        mvc.perform(get("/api/admin/applications").header("Authorization", "Bearer " + pod("shop", "refused"))).andExpect(status().isUnauthorized());
    }

    @Test
    void anUnreachableKubernetesIsA503SoTheAgentRetries() throws Exception {
        apiStatus = 500;
        read(pod("shop", "orders")).andExpect(status().isServiceUnavailable()).andExpect(jsonPath("$.code").value("KUBERNETES_UNAVAILABLE"));
        // Client credentials do not depend on Kubernetes.
        mvc.perform(get("/api/v1/secrets").header("X-Vault-Client-Id", "order-service-dev").header("X-Vault-Client-Secret", "dummy-dev-client-secret"))
                .andExpect(status().isOk());
    }

    @Test
    void rulesAreValidated() throws Exception {
        String admin = admin();
        long app = demoApp(admin);
        addRule(admin, app, "dev", "shop", "default").andExpect(status().isBadRequest());
        addRule(admin, app, "dev", "Shop", "api").andExpect(status().isBadRequest());
        addRule(admin, app, "dev", "shop", "api").andExpect(status().isCreated());
        addRule(admin, app, "prod", "shop", "api").andExpect(status().isConflict()).andExpect(jsonPath("$.message", containsString("order-service (dev)")));
        mvc.perform(get("/api/admin/kubernetes").header("Authorization", admin)).andExpect(jsonPath("$.enabled").value(true)).andExpect(jsonPath("$.audience").value("vault-manager"));
        addRule("Bearer nope", app, "dev", "shop", "x").andExpect(status().isUnauthorized());
    }
}
