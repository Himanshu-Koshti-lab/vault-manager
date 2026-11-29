package com.example.vault.web;

import com.example.vault.domain.Environment;
import com.example.vault.domain.VaultApplication;
import com.example.vault.service.ApplicationService;
import com.example.vault.service.AuditService;
import com.example.vault.service.CredentialService;
import com.example.vault.service.SecretService;
import com.example.vault.web.dto.Dtos.*;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

/**
 * Admin API used by the React UI. Secret values can be written here but are NEVER returned.
 */
@RestController
@RequestMapping("/api/admin")
public class AdminController {
    private final ApplicationService applications;
    private final SecretService secrets;
    private final CredentialService credentials;
    private final AuditService audit;

    public AdminController(ApplicationService applications, SecretService secrets,
                           CredentialService credentials, AuditService audit) {
        this.applications = applications;
        this.secrets = secrets;
        this.credentials = credentials;
        this.audit = audit;
    }

    // ---------------------------------------------------------------- applications

    @GetMapping("/applications")
    public List<ApplicationView> listApplications() {
        return applications.list();
    }

    @GetMapping("/applications/{appId}")
    public ApplicationView getApplication(@PathVariable Long appId) {
        return applications.get(appId);
    }

    @PostMapping("/applications")
    @ResponseStatus(HttpStatus.CREATED)
    public ApplicationView createApplication(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody CreateApplicationRequest req) {
        return applications.create(req.name(), req.description(), jwt.getSubject());
    }

    @DeleteMapping("/applications/{appId}")
    public ResponseEntity<Void> deleteApplication(@AuthenticationPrincipal Jwt jwt, @PathVariable Long appId) {
        applications.delete(appId, jwt.getSubject());
        return ResponseEntity.noContent().build();
    }

    // ---------------------------------------------------------------- secrets (write-only)

    @GetMapping("/applications/{appId}/envs/{env}/secrets")
    public List<SecretMetadata> listSecrets(@PathVariable Long appId, @PathVariable String env) {
        return secrets.listMetadata(applications.find(appId), Environment.from(env));
    }

    @PostMapping("/applications/{appId}/envs/{env}/secrets")
    @ResponseStatus(HttpStatus.CREATED)
    public SecretMetadata createSecret(@AuthenticationPrincipal Jwt jwt, @PathVariable Long appId, @PathVariable String env,
                                       @Valid @RequestBody CreateSecretRequest req) {
        return secrets.create(applications.find(appId), Environment.from(env), req.key(), req.value(), jwt.getSubject());
    }

    @PutMapping("/applications/{appId}/envs/{env}/secrets/{key}")
    public SecretMetadata updateSecret(@AuthenticationPrincipal Jwt jwt, @PathVariable Long appId, @PathVariable String env,
                                       @PathVariable String key, @Valid @RequestBody UpdateSecretRequest req) {
        return secrets.update(applications.find(appId), Environment.from(env), key, req.value(), jwt.getSubject());
    }

    @DeleteMapping("/applications/{appId}/envs/{env}/secrets/{key}")
    public ResponseEntity<Void> deleteSecret(@AuthenticationPrincipal Jwt jwt, @PathVariable Long appId,
                                             @PathVariable String env, @PathVariable String key) {
        secrets.delete(applications.find(appId), Environment.from(env), key, jwt.getSubject());
        return ResponseEntity.noContent().build();
    }

    // ---------------------------------------------------------------- client credentials

    @GetMapping("/applications/{appId}/envs/{env}/credentials")
    public List<CredentialView> listCredentials(@PathVariable Long appId, @PathVariable String env) {
        return credentials.list(applications.find(appId), Environment.from(env));
    }

    @PostMapping("/applications/{appId}/envs/{env}/credentials")
    @ResponseStatus(HttpStatus.CREATED)
    public NewCredentialResponse createCredential(@AuthenticationPrincipal Jwt jwt, @PathVariable Long appId,
                                                  @PathVariable String env, @Valid @RequestBody(required = false) CreateCredentialRequest req) {
        VaultApplication app = applications.find(appId);
        return credentials.create(app, Environment.from(env), req == null ? null : req.label(), jwt.getSubject());
    }

    @PatchMapping("/applications/{appId}/credentials/{clientId}")
    public ResponseEntity<Void> toggleCredential(@AuthenticationPrincipal Jwt jwt, @PathVariable Long appId,
                                                 @PathVariable String clientId, @RequestBody Map<String, Boolean> body) {
        Boolean enabled = body.get("enabled");
        if (enabled == null) throw ApiException.badRequest("'enabled' is required");
        credentials.setEnabled(applications.find(appId), clientId, enabled, jwt.getSubject());
        return ResponseEntity.noContent().build();
    }

    @DeleteMapping("/applications/{appId}/credentials/{clientId}")
    public ResponseEntity<Void> revokeCredential(@AuthenticationPrincipal Jwt jwt, @PathVariable Long appId,
                                                 @PathVariable String clientId) {
        credentials.revoke(applications.find(appId), clientId, jwt.getSubject());
        return ResponseEntity.noContent().build();
    }

    // ---------------------------------------------------------------- audit

    @GetMapping("/audit")
    public List<AuditView> audit(@RequestParam(defaultValue = "100") int limit) {
        return audit.recent(limit);
    }
}
