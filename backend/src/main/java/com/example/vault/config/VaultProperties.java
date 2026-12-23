package com.example.vault.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.util.List;

@ConfigurationProperties(prefix = "vault")
public record VaultProperties(
        String masterKey,
        String jwtSecret,
        long jwtExpiryMinutes,
        Admin admin,
        boolean seedDemoData,
        boolean devLogin,
        List<String> corsAllowedOrigins,
        Security security,
        Transport transport,
        Kubernetes kubernetes
) {
    public record Admin(String username, String password) {}

    /*
     * devLogin: the sign-in page offers a one-click sign-in as the configured admin, without a password. Only for a
     * local machine: Spring profile "dev" turns it on (application-dev.yml), and it is off everywhere else.
     */

    /**
     * @param requireHttps reject every request that did not arrive over HTTPS (directly, or via a
     *                     trusted proxy/load balancer that sets X-Forwarded-Proto: https)
     */
    public record Security(boolean requireHttps) {}

    /**
     * In-browser payload encryption.
     * @param keyRotationHours how long a transport key pair is handed out before a new one is generated
     * @param nonceTtlSeconds  how long a single-use nonce stays valid after it is issued
     */
    public record Transport(long keyRotationHours, long nonceTtlSeconds) {}

    /**
     * Kubernetes sign-in: pods read their secrets with their ServiceAccount token instead of a client id and secret.
     * @param apiUrl    the Kubernetes API the vault asks whether a token is genuine
     * @param audience  tokens must be issued for this audience
     * @param tokenFile the vault's own token for that API (needs "create" on tokenreviews); blank with kubectl proxy
     * @param caFile    CA of that API; blank for plain HTTP or a public certificate
     */
    public record Kubernetes(boolean enabled, String apiUrl, String audience, String tokenFile, String caFile) {}
}
