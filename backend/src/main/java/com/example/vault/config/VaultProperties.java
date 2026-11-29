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
        List<String> corsAllowedOrigins
) {
    public record Admin(String username, String password) {}
}
