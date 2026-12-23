package com.example.vault.web.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.List;
import java.util.Map;

/** Request/response payloads. Note: no admin-facing DTO ever carries a secret value. */
public final class Dtos {
    private Dtos() {}

    public static final String KEY_PATTERN = "^[A-Za-z0-9._-]{1,128}$";
    public static final String APP_PATTERN = "^[a-z0-9][a-z0-9-]{1,62}$";

    // ---- transport encryption (see TransportCryptoService / docs/encryption-and-https.md)
    /** A value encrypted in the client. All fields base64. */
    public record EncryptedPayload(@NotBlank @Size(max = 64) String keyId,
                                   @NotBlank @Size(max = 1024) String encryptedKey,
                                   @NotBlank @Size(max = 64) String iv,
                                   @NotBlank @Size(max = 32768) String ciphertext) {}
    public record TransportKeyResponse(String keyId, String algorithm, String publicKey, String nonce, Instant nonceExpiresAt) {}

    // ---- auth
    /** password: encrypted {"password": "..."} */
    public record LoginRequest(@NotBlank String username, @NotNull @Valid EncryptedPayload password) {}
    public record LoginResponse(String token, String username, Instant expiresAt) {}
    /** passwords: encrypted {"currentPassword": "...", "newPassword": "..."} */
    public record ChangePasswordRequest(@NotNull @Valid EncryptedPayload passwords) {}

    // ---- applications
    public record CreateApplicationRequest(
            @NotBlank @Pattern(regexp = APP_PATTERN, message = "lowercase letters, digits and '-' (2-63 chars)") String name,
            @Size(max = 500) String description) {}
    public record ApplicationView(Long id, String name, String description, Instant createdAt, Map<String, Long> secretCounts) {}

    // ---- secrets (admin: write-only values, always encrypted in the browser)
    public static final int MAX_VALUE_LENGTH = 4000;
    /** value: encrypted {"value": "..."} */
    public record CreateSecretRequest(
            @NotBlank @Pattern(regexp = KEY_PATTERN, message = "letters, digits, '.', '_' or '-' (max 128)") String key,
            @NotNull @Valid EncryptedPayload value) {}
    /** value: encrypted {"value": "..."} */
    public record UpdateSecretRequest(@NotNull @Valid EncryptedPayload value) {}
    public record SecretMetadata(String key, int version, Instant createdAt, Instant updatedAt, String updatedBy) {}

    // ---- client credentials
    public record CreateCredentialRequest(@Size(max = 100) String label) {}
    public record CredentialView(String clientId, String label, boolean enabled, Instant createdAt, Instant lastUsedAt) {}
    /** Returned exactly once when a credential is created. */
    public record NewCredentialResponse(String clientId, String clientSecret, String application, String environment,
                                        String note) {}

    // ---- Kubernetes access rules
    /** RFC 1123 label: a namespace, and the ServiceAccount names we accept. */
    public static final String K8S_NAME_PATTERN = "^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$";
    public record CreateKubernetesAccessRequest(
            @NotBlank @Pattern(regexp = K8S_NAME_PATTERN, message = "lowercase letters, digits and '-' (at most 63 chars)") String namespace,
            @NotBlank @Pattern(regexp = K8S_NAME_PATTERN, message = "lowercase letters, digits and '-' (at most 63 chars)") String serviceAccount) {}
    public record KubernetesAccessView(Long id, String namespace, String serviceAccount, boolean enabled,
                                       Instant createdAt, String createdBy, Instant lastUsedAt) {}
    /** Whether this vault accepts Kubernetes tokens, and the audience they must be issued for. */
    public record KubernetesStatus(boolean enabled, String audience) {}

    // ---- client (consumer) API
    public record SecretBundle(String application, String environment, Map<String, String> secrets, List<String> missing) {}
    public record SecretValue(String application, String environment, String key, String value, int version) {}
    public record FetchSecretsRequest(List<String> keys) {}

    // ---- audit
    public record AuditView(Long id, Instant timestamp, String actor, String actorType, String action,
                            String application, String environment, String details) {}

    /** One page of audit events, newest first, plus the action names available for filtering. */
    public record AuditPage(List<AuditView> items, int page, int size, long totalItems, int totalPages,
                            List<String> actions) {}
}
