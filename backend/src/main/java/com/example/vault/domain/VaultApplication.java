package com.example.vault.domain;

import jakarta.persistence.*;

import java.time.Instant;

/** A client application (e.g. "order-service") that owns secrets in each environment. */
@Entity
@Table(name = "applications")
public class VaultApplication {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true, length = 64)
    private String name;

    @Column(length = 500)
    private String description;

    @Column(nullable = false)
    private Instant createdAt = Instant.now();

    protected VaultApplication() {}

    public VaultApplication(String name, String description) {
        this.name = name;
        this.description = description;
    }

    public Long getId() { return id; }
    public String getName() { return name; }
    public String getDescription() { return description; }
    public void setDescription(String description) { this.description = description; }
    public Instant getCreatedAt() { return createdAt; }
}
