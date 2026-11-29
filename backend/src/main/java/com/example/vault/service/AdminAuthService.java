package com.example.vault.service;

import com.example.vault.config.VaultProperties;
import com.example.vault.domain.AdminUser;
import com.example.vault.repository.AdminUserRepository;
import com.example.vault.web.ApiException;
import com.example.vault.web.dto.Dtos.LoginResponse;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;

@Service
public class AdminAuthService {
    private final AdminUserRepository admins;
    private final PasswordEncoder encoder;
    private final JwtEncoder jwtEncoder;
    private final VaultProperties props;
    private final AuditService audit;

    public AdminAuthService(AdminUserRepository admins, PasswordEncoder encoder, JwtEncoder jwtEncoder,
                            VaultProperties props, AuditService audit) {
        this.admins = admins;
        this.encoder = encoder;
        this.jwtEncoder = jwtEncoder;
        this.props = props;
        this.audit = audit;
    }

    public LoginResponse login(String username, String password) {
        AdminUser user = admins.findByUsername(username).orElse(null);
        if (user == null || !encoder.matches(password, user.getPasswordHash())) {
            audit.admin(username, "LOGIN_FAILED", null, null, null);
            throw new ApiException(HttpStatus.UNAUTHORIZED, "Invalid username or password");
        }
        Instant now = Instant.now();
        Instant exp = now.plus(props.jwtExpiryMinutes(), ChronoUnit.MINUTES);
        JwtClaimsSet claims = JwtClaimsSet.builder()
                .issuer("vault-manager")
                .subject(user.getUsername())
                .issuedAt(now)
                .expiresAt(exp)
                .claim("roles", List.of("ADMIN"))
                .build();
        String token = jwtEncoder.encode(JwtEncoderParameters.from(JwsHeader.with(MacAlgorithm.HS256).build(), claims))
                .getTokenValue();
        audit.admin(username, "LOGIN", null, null, null);
        return new LoginResponse(token, user.getUsername(), exp);
    }

    @Transactional
    public void changePassword(String username, String current, String next) {
        AdminUser user = admins.findByUsername(username).orElseThrow(() -> ApiException.notFound("Admin user"));
        if (!encoder.matches(current, user.getPasswordHash())) {
            throw ApiException.badRequest("Current password is incorrect");
        }
        user.setPasswordHash(encoder.encode(next));
        audit.admin(username, "PASSWORD_CHANGED", null, null, null);
    }
}
