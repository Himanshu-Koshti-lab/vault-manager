import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;

/**
 * Minimal, dependency-free Java client (JDK 11+).
 * Run:  VAULT_URL=http://localhost:8080 VAULT_CLIENT_ID=order-service-dev \
 *       VAULT_CLIENT_SECRET=dummy-dev-client-secret java VaultClientExample.java
 */
public class VaultClientExample {
    public static void main(String[] args) throws Exception {
        String url = env("VAULT_URL", "http://localhost:8080");
        String clientId = env("VAULT_CLIENT_ID", "order-service-dev");
        String clientSecret = env("VAULT_CLIENT_SECRET", "dummy-dev-client-secret");
        String keys = "DB_URL,DB_USERNAME,DB_PASSWORD";

        HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
        HttpRequest req = HttpRequest.newBuilder(URI.create(url + "/api/v1/secrets?keys=" + URLEncoder.encode(keys, StandardCharsets.UTF_8)))
                .header("X-Vault-Client-Id", clientId)
                .header("X-Vault-Client-Secret", clientSecret)
                .timeout(Duration.ofSeconds(10))
                .GET().build();
        HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
        if (res.statusCode() != 200) {
            throw new IllegalStateException("Vault returned " + res.statusCode() + ": " + res.body());
        }
        // Parse with Jackson/Gson in a real app. Never log secret values in production!
        System.out.println(res.body());
    }

    private static String env(String name, String def) {
        String v = System.getenv(name);
        return v == null || v.isBlank() ? def : v;
    }
}
