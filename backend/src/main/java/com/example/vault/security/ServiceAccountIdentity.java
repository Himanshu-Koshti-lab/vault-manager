package com.example.vault.security;

/** A Kubernetes ServiceAccount, as confirmed by the cluster. */
public record ServiceAccountIdentity(String namespace, String name) {
    @Override
    public String toString() {
        return namespace + "/" + name;
    }
}
