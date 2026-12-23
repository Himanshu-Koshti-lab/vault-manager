package com.example.vault.web;

import com.example.vault.crypto.TransportContext;
import com.example.vault.crypto.TransportCryptoService;
import com.example.vault.domain.Environment;
import com.example.vault.domain.VaultApplication;
import com.example.vault.security.KubernetesTokenVerifier;
import com.example.vault.service.ApplicationService;
import com.example.vault.service.AuditService;
import com.example.vault.service.CredentialService;
import com.example.vault.service.KubernetesAccessService;
import com.example.vault.service.SecretService;
import com.example.vault.web.dto.Dtos.*;

import static com.example.vault.web.dto.Dtos.MAX_VALUE_LENGTH;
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
    private final KubernetesAccessService kubernetesAccess;
    private final KubernetesTokenVerifier kubernetes;
    private final AuditService audit;
    private final TransportCryptoService transport;

    public AdminController(ApplicationService applications, SecretService secrets,
                           CredentialService credentials, KubernetesAccessService kubernetesAccess,
                           KubernetesTokenVerifier kubernetes, AuditService audit, TransportCryptoService transport) {
        this.applications = applications;
        this.secrets = secrets;
        this.credentials = credentials;
        this.kubernetesAccess = kubernetesAccess;
        this.kubernetes = kubernetes;
        this.audit = audit;
        this.transport = transport;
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
        Environment e = Environment.from(env);
        String value = openValue(req.value(), TransportContext.secretCreate(appId, e, req.key()));
        return secrets.create(applications.find(appId), e, req.key(), value, jwt.getSubject());
    }

    @PutMapping("/applications/{appId}/envs/{env}/secrets/{key}")
    public SecretMetadata updateSecret(@AuthenticationPrincipal Jwt jwt, @PathVariable Long appId, @PathVariable String env,
                                       @PathVariable String key, @Valid @RequestBody UpdateSecretRequest req) {
        Environment e = Environment.from(env);
        String value = openValue(req.value(), TransportContext.secretUpdate(appId, e, key));
        return secrets.update(applications.find(appId), e, key, value, jwt.getSubject());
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

    // ---------------------------------------------------------------- Kubernetes access rules

    @GetMapping("/kubernetes")
    public KubernetesStatus kubernetesStatus() {
        return new KubernetesStatus(kubernetes.enabled(), kubernetes.audience());
    }

    @GetMapping("/applications/{appId}/envs/{env}/kubernetes-access")
    public List<KubernetesAccessView> listKubernetesAccess(@PathVariable Long appId, @PathVariable String env) {
        return kubernetesAccess.list(applications.find(appId), Environment.from(env));
    }

    @PostMapping("/applications/{appId}/envs/{env}/kubernetes-access")
    @ResponseStatus(HttpStatus.CREATED)
    public KubernetesAccessView createKubernetesAccess(@AuthenticationPrincipal Jwt jwt, @PathVariable Long appId,
                                                       @PathVariable String env, @Valid @RequestBody CreateKubernetesAccessRequest req) {
        return kubernetesAccess.create(applications.find(appId), Environment.from(env), req.namespace(), req.serviceAccount(), jwt.getSubject());
    }

    @PatchMapping("/applications/{appId}/kubernetes-access/{ruleId}")
    public ResponseEntity<Void> toggleKubernetesAccess(@AuthenticationPrincipal Jwt jwt, @PathVariable Long appId,
                                                       @PathVariable Long ruleId, @RequestBody Map<String, Boolean> body) {
        Boolean enabled = body.get("enabled");
        if (enabled == null) throw ApiException.badRequest("'enabled' is required");
        kubernetesAccess.setEnabled(applications.find(appId), ruleId, enabled, jwt.getSubject());
        return ResponseEntity.noContent().build();
    }

    @DeleteMapping("/applications/{appId}/kubernetes-access/{ruleId}")
    public ResponseEntity<Void> deleteKubernetesAccess(@AuthenticationPrincipal Jwt jwt, @PathVariable Long appId,
                                                       @PathVariable Long ruleId) {
        kubernetesAccess.delete(applications.find(appId), ruleId, jwt.getSubject());
        return ResponseEntity.noContent().build();
    }

    /** Decrypts an in-browser encrypted secret value and validates it. */
    private String openValue(EncryptedPayload payload, String context) {
        String value = transport.open(payload, context, "value").get("value");
        if (value.isBlank()) throw ApiException.badRequest("value: must not be blank");
        if (value.length() > MAX_VALUE_LENGTH) throw ApiException.badRequest("value: at most " + MAX_VALUE_LENGTH + " characters");
        return value;
    }

    // ---------------------------------------------------------------- audit

    @GetMapping("/audit")
    public List<AuditView> audit(@RequestParam(defaultValue = "100") int limit) {
        return audit.recent(limit);
    }

    @GetMapping("/audit/page")
    public AuditPage auditPage(@RequestParam(defaultValue = "0") int page,
                               @RequestParam(defaultValue = "25") int size,
                               @RequestParam(required = false) String q,
                               @RequestParam(required = false) String actorType,
                               @RequestParam(required = false) String env,
                               @RequestParam(required = false) String action) {
        return audit.page(page, size, q, actorType, env == null || env.isBlank() ? null : Environment.from(env), action);
    }
}
