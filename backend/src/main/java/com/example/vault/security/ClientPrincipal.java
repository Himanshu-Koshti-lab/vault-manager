package com.example.vault.security;

import com.example.vault.domain.Environment;

/** The authenticated consumer application. Its scope is fixed to one application + environment. */
public record ClientPrincipal(String clientId, Long applicationId, String applicationName, Environment environment) {}
