package com.example.vault.domain;

import jakarta.persistence.*;

import java.time.Instant;

/**
 * Lets the pods of one Kubernetes ServiceAccount read the secrets of exactly one (application, environment) pair.
 * Holds no credential: the pod's token is checked with Kubernetes on every read.
 */
@Entity
@Table(name = "kubernetes_access",
        uniqueConstraints = @UniqueConstraint(columnNames = {"namespace", "service_account"}))
public class KubernetesAccess {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "application_id")
    private VaultApplication application;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 8)
    private Environment environment;

    @Column(nullable = false, length = 63)
    private String namespace;

    @Column(nullable = false, length = 63)
    private String serviceAccount;

    @Column(nullable = false)
    private boolean enabled = true;

    @Column(nullable = false)
    private Instant createdAt = Instant.now();

    @Column(length = 64)
    private String createdBy;

    private Instant lastUsedAt;

    protected KubernetesAccess() {}

    public KubernetesAccess(VaultApplication application, Environment environment, String namespace,
                            String serviceAccount, String createdBy) {
        this.application = application;
        this.environment = environment;
        this.namespace = namespace;
        this.serviceAccount = serviceAccount;
        this.createdBy = createdBy;
    }

    public Long getId() { return id; }
    public VaultApplication getApplication() { return application; }
    public Environment getEnvironment() { return environment; }
    public String getNamespace() { return namespace; }
    public String getServiceAccount() { return serviceAccount; }
    public boolean isEnabled() { return enabled; }
    public void setEnabled(boolean enabled) { this.enabled = enabled; }
    public Instant getCreatedAt() { return createdAt; }
    public String getCreatedBy() { return createdBy; }
    public Instant getLastUsedAt() { return lastUsedAt; }
    public void setLastUsedAt(Instant lastUsedAt) { this.lastUsedAt = lastUsedAt; }

    /** "namespace/serviceaccount": the name in the audit log. */
    public String identity() { return namespace + "/" + serviceAccount; }
}
