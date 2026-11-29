package com.example.vault.domain;

import com.example.vault.web.ApiException;
import org.springframework.http.HttpStatus;

import java.util.Locale;

/** Deployment environments a secret can belong to. */
public enum Environment {
    DEV, QA, PROD;

    public static Environment from(String value) {
        try {
            return Environment.valueOf(value.trim().toUpperCase(Locale.ROOT));
        } catch (RuntimeException e) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Unknown environment '" + value + "'. Use one of: dev, qa, prod");
        }
    }

    public String slug() {
        return name().toLowerCase(Locale.ROOT);
    }
}
