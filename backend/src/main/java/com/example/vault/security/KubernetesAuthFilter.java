package com.example.vault.security;

import com.example.vault.service.KubernetesAccessService;
import com.example.vault.web.dto.ApiError;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.util.List;
import java.util.Optional;

/**
 * Authenticates pods on /api/v1/** by their Kubernetes ServiceAccount token: Authorization: Bearer &lt;token&gt;.
 * Runs after {@link ClientCredentialsAuthFilter}; a client id and secret keep working as before.
 *
 * 401: Kubernetes does not accept the token. 403: it does, but no enabled rule names the ServiceAccount.
 * 503: Kubernetes could not be asked.
 */
public class KubernetesAuthFilter extends OncePerRequestFilter {
    private static final Logger log = LoggerFactory.getLogger(KubernetesAuthFilter.class);

    private final KubernetesTokenVerifier verifier;
    private final KubernetesAccessService access;
    private final ObjectMapper mapper;

    public KubernetesAuthFilter(KubernetesTokenVerifier verifier, KubernetesAccessService access, ObjectMapper mapper) {
        this.verifier = verifier;
        this.access = access;
        this.mapper = mapper;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
            throws ServletException, IOException {
        String auth = req.getHeader("Authorization");
        boolean bearer = auth != null && auth.regionMatches(true, 0, "Bearer ", 0, 7);
        if (!bearer || !verifier.enabled() || SecurityContextHolder.getContext().getAuthentication() != null) {
            chain.doFilter(req, res);
            return;
        }
        Optional<ServiceAccountIdentity> who;
        try {
            who = verifier.verify(auth.substring(7).trim());
        } catch (KubernetesTokenVerifier.UnavailableException e) {
            log.warn("Kubernetes sign-in: {}", e.getMessage());
            reject(res, HttpStatus.SERVICE_UNAVAILABLE, "KUBERNETES_UNAVAILABLE", "The vault cannot reach Kubernetes to check this token. Try again");
            return;
        }
        if (who.isPresent()) {
            Optional<ClientPrincipal> principal = access.authorize(who.get());
            if (principal.isEmpty()) {
                reject(res, HttpStatus.FORBIDDEN, "KUBERNETES_ACCESS_DENIED",
                        "No enabled access rule for ServiceAccount " + who.get() + ". Ask a vault admin to add it");
                return;
            }
            SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(
                    principal.get(), null, List.of(new SimpleGrantedAuthority("ROLE_CLIENT"))));
        }
        chain.doFilter(req, res);
    }

    private void reject(HttpServletResponse res, HttpStatus status, String code, String message) throws IOException {
        res.setStatus(status.value());
        res.setContentType(MediaType.APPLICATION_JSON_VALUE);
        mapper.writeValue(res.getOutputStream(), ApiError.of(status, code, message));
    }
}
