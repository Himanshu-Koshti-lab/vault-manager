package com.example.vault.security;

import com.example.vault.service.CredentialService;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.List;

/**
 * Authenticates consumer applications on /api/v1/**.
 * Accepts either:
 *   X-Vault-Client-Id: ...  +  X-Vault-Client-Secret: ...
 * or
 *   Authorization: Basic base64(clientId:clientSecret)
 */
public class ClientCredentialsAuthFilter extends OncePerRequestFilter {
    public static final String HEADER_ID = "X-Vault-Client-Id";
    public static final String HEADER_SECRET = "X-Vault-Client-Secret";

    private final CredentialService credentials;

    public ClientCredentialsAuthFilter(CredentialService credentials) {
        this.credentials = credentials;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
            throws ServletException, IOException {
        String id = req.getHeader(HEADER_ID);
        String secret = req.getHeader(HEADER_SECRET);
        String auth = req.getHeader("Authorization");
        if ((id == null || secret == null) && auth != null && auth.regionMatches(true, 0, "Basic ", 0, 6)) {
            try {
                String decoded = new String(Base64.getDecoder().decode(auth.substring(6).trim()), StandardCharsets.UTF_8);
                int idx = decoded.indexOf(':');
                if (idx > 0) {
                    id = decoded.substring(0, idx);
                    secret = decoded.substring(idx + 1);
                }
            } catch (IllegalArgumentException ignored) {
                // malformed header -> unauthenticated
            }
        }
        if (id != null && secret != null && !id.isBlank() && !secret.isBlank()) {
            credentials.authenticate(id.trim(), secret.trim()).ifPresent(principal -> {
                var token = new UsernamePasswordAuthenticationToken(principal, null,
                        List.of(new SimpleGrantedAuthority("ROLE_CLIENT")));
                SecurityContextHolder.getContext().setAuthentication(token);
            });
        }
        chain.doFilter(req, res);
    }
}
