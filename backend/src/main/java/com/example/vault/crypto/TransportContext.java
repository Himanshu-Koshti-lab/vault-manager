package com.example.vault.crypto;

import com.example.vault.domain.Environment;

/**
 * Additional authenticated data (AAD) for in-browser encrypted payloads. The browser and the server
 * build the same string independently; AES-GCM decryption fails if they differ, so a payload made for
 * one target (e.g. the DEV value of DB_PASSWORD) cannot be replayed against another (PROD).
 *
 * Format: vault-transport:v1|<purpose>|<target...>
 */
public final class TransportContext {
    private static final String PREFIX = "vault-transport:v1|";

    private TransportContext() {}

    public static String login(String username) {
        return PREFIX + "login|" + username;
    }

    public static String changePassword(String username) {
        return PREFIX + "change-password|" + username;
    }

    public static String secretCreate(long applicationId, Environment env, String key) {
        return PREFIX + "secret-create|" + applicationId + "|" + env.slug() + "|" + key;
    }

    public static String secretUpdate(long applicationId, Environment env, String key) {
        return PREFIX + "secret-update|" + applicationId + "|" + env.slug() + "|" + key;
    }
}
