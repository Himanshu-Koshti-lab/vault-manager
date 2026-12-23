package com.example.vault.security;

import com.example.vault.config.VaultProperties;
import org.springframework.stereotype.Component;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManagerFactory;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.security.cert.Certificate;
import java.security.cert.CertificateFactory;
import java.time.Duration;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * Asks Kubernetes whether a ServiceAccount token is genuine (TokenReview), so a pod can sign in without a stored
 * credential. Kubernetes also refuses tokens that have expired and tokens of deleted pods.
 *
 * The token must be issued for this vault's audience: a token meant for the Kubernetes API or another service is refused.
 */
@Component
public class KubernetesTokenVerifier {
    private static final String USER_PREFIX = "system:serviceaccount:";
    private static final Duration TIMEOUT = Duration.ofSeconds(5);

    private final VaultProperties.Kubernetes settings;
    private final ObjectMapper mapper;
    private final HttpClient http;

    public KubernetesTokenVerifier(VaultProperties props, ObjectMapper mapper) {
        this.settings = props.kubernetes();
        this.mapper = mapper;
        this.http = enabled() ? client() : null;
    }

    /** Kubernetes could not be asked: not the caller's fault, and worth a retry. */
    public static class UnavailableException extends Exception {
        UnavailableException(String message, Throwable cause) {
            super(message, cause);
        }
    }

    public boolean enabled() {
        return settings != null && settings.enabled();
    }

    public String audience() {
        return settings == null ? null : settings.audience();
    }

    /** Who the token belongs to, or empty when Kubernetes does not accept it for this vault. */
    public Optional<ServiceAccountIdentity> verify(String token) throws UnavailableException {
        // Tokens that cannot be right are refused here, without a call to the Kubernetes API.
        if (!enabled() || !claimsOurAudience(token)) return Optional.empty();

        JsonNode status = review(token).path("status");
        if (!status.path("authenticated").asBoolean(false) || !contains(status.path("audiences"), settings.audience())) {
            return Optional.empty();
        }
        String user = status.path("user").path("username").asString("");
        if (!user.startsWith(USER_PREFIX)) return Optional.empty();
        String[] parts = user.substring(USER_PREFIX.length()).split(":");
        return parts.length == 2 ? Optional.of(new ServiceAccountIdentity(parts[0], parts[1])) : Optional.empty();
    }

    private JsonNode review(String token) throws UnavailableException {
        try {
            String body = mapper.writeValueAsString(Map.of(
                    "apiVersion", "authentication.k8s.io/v1", "kind", "TokenReview",
                    "spec", Map.of("token", token, "audiences", List.of(settings.audience()))));
            HttpRequest.Builder req = HttpRequest.newBuilder(
                            URI.create(settings.apiUrl().replaceAll("/+$", "") + "/apis/authentication.k8s.io/v1/tokenreviews"))
                    .header("Content-Type", "application/json").timeout(TIMEOUT)
                    .POST(HttpRequest.BodyPublishers.ofString(body));
            // The vault's own token, read each time because Kubernetes renews the file. Blank for `kubectl proxy`.
            if (has(settings.tokenFile())) {
                req.header("Authorization", "Bearer " + Files.readString(Path.of(settings.tokenFile())).trim());
            }
            HttpResponse<String> res = http.send(req.build(), HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() / 100 != 2) {
                throw new UnavailableException("TokenReview answered HTTP " + res.statusCode(), null);
            }
            return mapper.readTree(res.body());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new UnavailableException("TokenReview interrupted", e);
        } catch (IOException | JacksonException e) {
            throw new UnavailableException("TokenReview failed: " + e, e);
        }
    }

    /** Reads the unverified claims only to skip hopeless calls; Kubernetes checks the audience again. */
    private boolean claimsOurAudience(String token) {
        String[] parts = token.split("\\.", -1);
        if (parts.length != 3) return false;
        try {
            JsonNode aud = mapper.readTree(Base64.getUrlDecoder().decode(parts[1])).path("aud");
            return aud.isString() ? aud.asString().equals(settings.audience()) : contains(aud, settings.audience());
        } catch (IllegalArgumentException | JacksonException e) {
            return false;
        }
    }

    private static boolean contains(JsonNode array, String value) {
        for (JsonNode n : array) if (value.equals(n.asString(""))) return true;
        return false;
    }

    private HttpClient client() {
        // HTTP/1.1: over plain HTTP the default asks to upgrade to HTTP/2, which `kubectl proxy` answers with a 500.
        HttpClient.Builder builder = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).connectTimeout(TIMEOUT);
        if (has(settings.caFile())) builder.sslContext(trusting(Path.of(settings.caFile())));
        return builder.build();
    }

    private static SSLContext trusting(Path caFile) {
        try (InputStream in = Files.newInputStream(caFile)) {
            KeyStore store = KeyStore.getInstance(KeyStore.getDefaultType());
            store.load(null, null);
            int i = 0;
            for (Certificate c : CertificateFactory.getInstance("X.509").generateCertificates(in)) {
                store.setCertificateEntry("kubernetes-ca-" + i++, c);
            }
            TrustManagerFactory trust = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
            trust.init(store);
            SSLContext context = SSLContext.getInstance("TLS");
            context.init(null, trust.getTrustManagers(), null);
            return context;
        } catch (IOException | GeneralSecurityException e) {
            throw new IllegalStateException("Kubernetes sign-in is on, but its CA file " + caFile + " cannot be used", e);
        }
    }

    private static boolean has(String s) {
        return s != null && !s.isBlank();
    }
}
