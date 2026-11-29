package com.example.vault.web;

import com.example.vault.domain.VaultApplication;
import com.example.vault.security.ClientPrincipal;
import com.example.vault.service.ApplicationService;
import com.example.vault.service.SecretService;
import com.example.vault.web.dto.Dtos.FetchSecretsRequest;
import com.example.vault.web.dto.Dtos.SecretBundle;
import com.example.vault.web.dto.Dtos.SecretValue;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.Arrays;
import java.util.List;

/**
 * Consumer API for backend applications. The caller's credential decides which application and
 * environment are visible - a dev credential can never read qa/prod secrets.
 */
@RestController
@RequestMapping("/api/v1/secrets")
public class ClientSecretsController {
    private final ApplicationService applications;
    private final SecretService secrets;

    public ClientSecretsController(ApplicationService applications, SecretService secrets) {
        this.applications = applications;
        this.secrets = secrets;
    }

    /** GET /api/v1/secrets              -> all secrets
     *  GET /api/v1/secrets?keys=A,B,C    -> only the listed keys */
    @GetMapping
    public ResponseEntity<SecretBundle> all(@AuthenticationPrincipal ClientPrincipal client,
                                            @RequestParam(required = false) String keys) {
        List<String> wanted = keys == null || keys.isBlank() ? null
                : Arrays.stream(keys.split(",")).map(String::trim).filter(s -> !s.isEmpty()).toList();
        return noStore(secrets.fetch(app(client), client.environment(), wanted, client.clientId()));
    }

    /** POST /api/v1/secrets/fetch {"keys":["A","B"]} -> only the listed keys */
    @PostMapping("/fetch")
    public ResponseEntity<SecretBundle> fetch(@AuthenticationPrincipal ClientPrincipal client,
                                              @RequestBody FetchSecretsRequest req) {
        return noStore(secrets.fetch(app(client), client.environment(), req.keys(), client.clientId()));
    }

    /** GET /api/v1/secrets/{key} -> one secret */
    @GetMapping("/{key}")
    public ResponseEntity<SecretValue> one(@AuthenticationPrincipal ClientPrincipal client, @PathVariable String key) {
        return noStore(secrets.fetchOne(app(client), client.environment(), key, client.clientId()));
    }

    private VaultApplication app(ClientPrincipal client) {
        return applications.find(client.applicationId());
    }

    private static <T> ResponseEntity<T> noStore(T body) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(body);
    }
}
