package com.example.vault.domain;

import jakarta.persistence.*;

import java.time.Instant;

/**
 * Credentials (client id + client secret) a backend application uses to read its secrets.
 * Each credential is bound to exactly one (application, environment) pair.
 * The client secret is stored as a BCrypt hash and shown in plain text only once, at creation.
 */
@Entity
@Table(name = "client_credentials")
public class ClientCredential {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true, length = 128)
    private String clientId;

    @Column(nullable = false, length = 100)
    private String secretHash;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "application_id")
    private VaultApplication application;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 8)
    private Environment environment;

    @Column(length = 100)
    private String label;

    @Column(nullable = false)
    private boolean enabled = true;

    @Column(nullable = false)
    private Instant createdAt = Instant.now();

    private Instant lastUsedAt;

    protected ClientCredential() {}

    public ClientCredential(String clientId, String secretHash, VaultApplication application, Environment environment, String label) {
        this.clientId = clientId;
        this.secretHash = secretHash;
        this.application = application;
        this.environment = environment;
        this.label = label;
    }

    public Long getId() { return id; }
    public String getClientId() { return clientId; }
    public String getSecretHash() { return secretHash; }
    public VaultApplication getApplication() { return application; }
    public Environment getEnvironment() { return environment; }
    public String getLabel() { return label; }
    public boolean isEnabled() { return enabled; }
    public void setEnabled(boolean enabled) { this.enabled = enabled; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getLastUsedAt() { return lastUsedAt; }
    public void setLastUsedAt(Instant lastUsedAt) { this.lastUsedAt = lastUsedAt; }
}
