package com.example.vault.domain;

import jakarta.persistence.*;

import java.time.Instant;

/**
 * A single key/value secret scoped to (application, environment).
 * The value is stored AES-256-GCM encrypted; it is never stored in plain text
 * and never returned to the admin UI.
 */
@Entity
@Table(name = "secrets",
        uniqueConstraints = @UniqueConstraint(columnNames = {"application_id", "environment", "secret_key"}))
public class Secret {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "application_id")
    private VaultApplication application;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 8)
    private Environment environment;

    @Column(name = "secret_key", nullable = false, length = 128)
    private String key;

    @Column(nullable = false, length = 8192)
    private String encryptedValue;

    @Column(nullable = false)
    private int version = 1;

    @Column(nullable = false)
    private Instant createdAt = Instant.now();

    @Column(nullable = false)
    private Instant updatedAt = Instant.now();

    @Column(length = 64)
    private String updatedBy;

    protected Secret() {}

    public Secret(VaultApplication application, Environment environment, String key, String encryptedValue, String updatedBy) {
        this.application = application;
        this.environment = environment;
        this.key = key;
        this.encryptedValue = encryptedValue;
        this.updatedBy = updatedBy;
    }

    public void rotate(String newEncryptedValue, String by) {
        this.encryptedValue = newEncryptedValue;
        this.version++;
        this.updatedAt = Instant.now();
        this.updatedBy = by;
    }

    public Long getId() { return id; }
    public VaultApplication getApplication() { return application; }
    public Environment getEnvironment() { return environment; }
    public String getKey() { return key; }
    public String getEncryptedValue() { return encryptedValue; }
    public int getVersion() { return version; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public String getUpdatedBy() { return updatedBy; }
}
