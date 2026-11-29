package com.example.vault.web.dto;

import jakarta.validation.constraints.NotBlank;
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

    // ---- auth
    public record LoginRequest(@NotBlank String username, @NotBlank String password) {}
    public record LoginResponse(String token, String username, Instant expiresAt) {}
    public record ChangePasswordRequest(@NotBlank String currentPassword,
                                        @NotBlank @Size(min = 8, max = 128) String newPassword) {}

    // ---- applications
    public record CreateApplicationRequest(
            @NotBlank @Pattern(regexp = APP_PATTERN, message = "lowercase letters, digits and '-' (2-63 chars)") String name,
            @Size(max = 500) String description) {}
    public record ApplicationView(Long id, String name, String description, Instant createdAt, Map<String, Long> secretCounts) {}

    // ---- secrets (admin: write-only values)
    public record CreateSecretRequest(
            @NotBlank @Pattern(regexp = KEY_PATTERN, message = "letters, digits, '.', '_' or '-' (max 128)") String key,
            @NotBlank @Size(max = 4000) String value) {}
    public record UpdateSecretRequest(@NotBlank @Size(max = 4000) String value) {}
    public record SecretMetadata(String key, int version, Instant createdAt, Instant updatedAt, String updatedBy) {}

    // ---- client credentials
    public record CreateCredentialRequest(@Size(max = 100) String label) {}
    public record CredentialView(String clientId, String label, boolean enabled, Instant createdAt, Instant lastUsedAt) {}
    /** Returned exactly once when a credential is created. */
    public record NewCredentialResponse(String clientId, String clientSecret, String application, String environment,
                                        String note) {}

    // ---- client (consumer) API
    public record SecretBundle(String application, String environment, Map<String, String> secrets, List<String> missing) {}
    public record SecretValue(String application, String environment, String key, String value, int version) {}
    public record FetchSecretsRequest(List<String> keys) {}

    // ---- audit
    public record AuditView(Long id, Instant timestamp, String actor, String actorType, String action,
                            String application, String environment, String details) {}
}
