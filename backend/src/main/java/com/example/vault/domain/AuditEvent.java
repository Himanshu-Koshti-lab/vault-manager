package com.example.vault.domain;

import jakarta.persistence.*;

import java.time.Instant;

/** Append-only audit trail. Never contains secret values. */
@Entity
@Table(name = "audit_events", indexes = @Index(columnList = "timestamp"))
public class AuditEvent {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private Instant timestamp = Instant.now();

    @Column(nullable = false, length = 128)
    private String actor;

    @Column(nullable = false, length = 16)
    private String actorType;

    @Column(nullable = false, length = 48)
    private String action;

    @Column(length = 64)
    private String applicationName;

    @Enumerated(EnumType.STRING)
    @Column(length = 8)
    private Environment environment;

    @Column(length = 1000)
    private String details;

    protected AuditEvent() {}

    public AuditEvent(String actor, String actorType, String action, String applicationName, Environment environment, String details) {
        this.actor = actor;
        this.actorType = actorType;
        this.action = action;
        this.applicationName = applicationName;
        this.environment = environment;
        this.details = details;
    }

    public Long getId() { return id; }
    public Instant getTimestamp() { return timestamp; }
    public String getActor() { return actor; }
    public String getActorType() { return actorType; }
    public String getAction() { return action; }
    public String getApplicationName() { return applicationName; }
    public Environment getEnvironment() { return environment; }
    public String getDetails() { return details; }
}
