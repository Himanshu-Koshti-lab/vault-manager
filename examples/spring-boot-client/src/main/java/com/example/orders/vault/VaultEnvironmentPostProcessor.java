package com.example.orders.vault;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.env.EnvironmentPostProcessor;
import org.springframework.core.Ordered;
import org.springframework.core.env.ConfigurableEnvironment;
import org.springframework.core.env.MapPropertySource;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Loads secrets from Vault Manager BEFORE the application context starts, and exposes them as a
 * high-priority property source. Any ${KEY} placeholder in application.yml then resolves from the vault.
 *
 * Configuration (env vars or application.yml):
 *   vault.url            e.g. http://localhost:8080
 *   vault.client-id      e.g. order-service-dev
 *   vault.client-secret  (inject via env var VAULT_CLIENT_SECRET, never commit it)
 *   vault.keys           optional comma-separated list; empty = load all secrets of the app/env
 *   vault.enabled        default true
 */
public class VaultEnvironmentPostProcessor implements EnvironmentPostProcessor, Ordered {

    @Override
    public void postProcessEnvironment(ConfigurableEnvironment env, SpringApplication application) {
        if (!env.getProperty("vault.enabled", Boolean.class, true)) return;
        String url = env.getRequiredProperty("vault.url");
        String clientId = env.getRequiredProperty("vault.client-id");
        String clientSecret = env.getRequiredProperty("vault.client-secret");
        String keys = env.getProperty("vault.keys", "");

        try {
            String query = keys.isBlank() ? "" : "?keys=" + URLEncoder.encode(keys, StandardCharsets.UTF_8);
            HttpRequest req = HttpRequest.newBuilder(URI.create(url + "/api/v1/secrets" + query))
                    .header("X-Vault-Client-Id", clientId)
                    .header("X-Vault-Client-Secret", clientSecret)
                    .timeout(Duration.ofSeconds(10))
                    .GET().build();
            HttpResponse<String> res = HttpClient.newHttpClient().send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() != 200) {
                throw new IllegalStateException("Vault returned HTTP " + res.statusCode() + ": " + res.body());
            }
            JsonNode body = new ObjectMapper().readTree(res.body());
            if (!body.path("missing").isEmpty()) {
                throw new IllegalStateException("Secrets missing in vault: " + body.get("missing"));
            }
            Map<String, Object> props = new LinkedHashMap<>();
            body.get("secrets").properties().forEach(e -> props.put(e.getKey(), e.getValue().asText()));
            env.getPropertySources().addFirst(new MapPropertySource("vault-manager", props));
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Interrupted while loading secrets from vault", e);
        } catch (Exception e) {
            // Fail fast: an app that cannot get its secrets should not start half-configured.
            throw new IllegalStateException("Could not load secrets from Vault Manager at " + url, e);
        }
    }

    @Override
    public int getOrder() {
        // after application.yml / env vars are loaded, so vault.* settings are available
        return Ordered.LOWEST_PRECEDENCE;
    }
}
