package com.example.vault.service;

import com.example.vault.domain.ClientCredential;
import com.example.vault.domain.Environment;
import com.example.vault.domain.VaultApplication;
import com.example.vault.repository.ClientCredentialRepository;
import com.example.vault.security.ClientPrincipal;
import com.example.vault.web.ApiException;
import com.example.vault.web.dto.Dtos.CredentialView;
import com.example.vault.web.dto.Dtos.NewCredentialResponse;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.SecureRandom;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;

@Service
public class CredentialService {
    private final ClientCredentialRepository repo;
    private final PasswordEncoder encoder;
    private final AuditService audit;
    private final SecureRandom random = new SecureRandom();
    /** Used to keep timing similar for unknown client ids (prevents client-id enumeration). */
    private final String dummyHash;

    public CredentialService(ClientCredentialRepository repo, PasswordEncoder encoder, AuditService audit) {
        this.repo = repo;
        this.encoder = encoder;
        this.audit = audit;
        this.dummyHash = encoder.encode("dummy-secret-for-timing");
    }

    @Transactional(readOnly = true)
    public List<CredentialView> list(VaultApplication app, Environment env) {
        return repo.findByApplicationAndEnvironmentOrderByCreatedAtDesc(app, env).stream()
                .map(c -> new CredentialView(c.getClientId(), c.getLabel(), c.isEnabled(), c.getCreatedAt(), c.getLastUsedAt()))
                .toList();
    }

    @Transactional
    public NewCredentialResponse create(VaultApplication app, Environment env, String label, String actor) {
        byte[] idBytes = new byte[4];
        random.nextBytes(idBytes);
        String clientId = app.getName() + "-" + env.slug() + "-" + HexFormat.of().formatHex(idBytes);
        byte[] secretBytes = new byte[32];
        random.nextBytes(secretBytes);
        String clientSecret = "vs_" + Base64.getUrlEncoder().withoutPadding().encodeToString(secretBytes);
        return store(app, env, clientId, clientSecret, label, actor);
    }

    /** Stores a credential with a caller-chosen id/secret (used for seeding demo data). */
    @Transactional
    public NewCredentialResponse store(VaultApplication app, Environment env, String clientId, String clientSecret,
                                       String label, String actor) {
        repo.save(new ClientCredential(clientId, encoder.encode(clientSecret), app, env, label));
        audit.admin(actor, "CREDENTIAL_CREATED", app.getName(), env, "clientId=" + clientId);
        return new NewCredentialResponse(clientId, clientSecret, app.getName(), env.slug(),
                "Copy the client secret now. It is stored as a BCrypt hash and cannot be shown again.");
    }

    @Transactional
    public void setEnabled(VaultApplication app, String clientId, boolean enabled, String actor) {
        ClientCredential c = owned(app, clientId);
        c.setEnabled(enabled);
        audit.admin(actor, enabled ? "CREDENTIAL_ENABLED" : "CREDENTIAL_DISABLED", app.getName(), c.getEnvironment(), "clientId=" + clientId);
    }

    @Transactional
    public void revoke(VaultApplication app, String clientId, String actor) {
        ClientCredential c = owned(app, clientId);
        repo.delete(c);
        audit.admin(actor, "CREDENTIAL_REVOKED", app.getName(), c.getEnvironment(), "clientId=" + clientId);
    }

    /** Verifies client id + secret against the stored BCrypt hash. */
    @Transactional
    public Optional<ClientPrincipal> authenticate(String clientId, String clientSecret) {
        Optional<ClientCredential> found = repo.findByClientId(clientId);
        if (found.isEmpty()) {
            encoder.matches(clientSecret, dummyHash);
            return Optional.empty();
        }
        ClientCredential c = found.get();
        if (!c.isEnabled() || !encoder.matches(clientSecret, c.getSecretHash())) {
            audit.client(clientId, "CLIENT_AUTH_FAILED", c.getApplication().getName(), c.getEnvironment(),
                    c.isEnabled() ? "bad secret" : "credential disabled");
            return Optional.empty();
        }
        c.setLastUsedAt(Instant.now());
        return Optional.of(new ClientPrincipal(c.getClientId(), c.getApplication().getId(), c.getApplication().getName(), c.getEnvironment()));
    }

    private ClientCredential owned(VaultApplication app, String clientId) {
        ClientCredential c = repo.findByClientId(clientId).orElseThrow(() -> ApiException.notFound("Credential"));
        if (!c.getApplication().getId().equals(app.getId())) throw ApiException.notFound("Credential");
        return c;
    }
}
