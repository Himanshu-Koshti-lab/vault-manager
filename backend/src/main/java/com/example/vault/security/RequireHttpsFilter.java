package com.example.vault.security;

import com.example.vault.web.dto.ApiError;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;

/**
 * Refuses requests that did not arrive over HTTPS. A request counts as secure when Tomcat terminated
 * TLS itself, or when a trusted proxy/load balancer said so via X-Forwarded-Proto (see
 * server.forward-headers-strategy). The health check stays reachable over HTTP for load balancers.
 *
 * Responds 403 instead of redirecting: by the time a plain-HTTP request arrives, any credentials or
 * secrets in it have already crossed the network, and a redirect would teach clients to keep using HTTP.
 */
public class RequireHttpsFilter extends OncePerRequestFilter {
    private final ObjectMapper mapper;

    public RequireHttpsFilter(ObjectMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return request.getRequestURI().equals("/actuator/health");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
            throws ServletException, IOException {
        if (req.isSecure()) {
            chain.doFilter(req, res);
            return;
        }
        res.setStatus(HttpStatus.FORBIDDEN.value());
        res.setContentType(MediaType.APPLICATION_JSON_VALUE);
        mapper.writeValue(res.getOutputStream(), ApiError.of(HttpStatus.FORBIDDEN, "HTTPS_REQUIRED",
                "HTTPS is required. Use https:// - this request was sent unencrypted."));
    }
}
