package com.example.vault.web;

import com.example.vault.service.AdminAuthService;
import com.example.vault.web.dto.Dtos.ChangePasswordRequest;
import com.example.vault.web.dto.Dtos.LoginRequest;
import com.example.vault.web.dto.Dtos.LoginResponse;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@RestController
@RequestMapping("/api/auth")
public class AuthController {
    private final AdminAuthService auth;

    public AuthController(AdminAuthService auth) {
        this.auth = auth;
    }

    @PostMapping("/login")
    public LoginResponse login(@Valid @RequestBody LoginRequest req) {
        return auth.login(req.username(), req.password());
    }

    @GetMapping("/me")
    public Map<String, Object> me(@AuthenticationPrincipal Jwt jwt) {
        return Map.of("username", jwt.getSubject(), "expiresAt", jwt.getExpiresAt());
    }

    @PostMapping("/change-password")
    public ResponseEntity<Void> changePassword(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody ChangePasswordRequest req) {
        auth.changePassword(jwt.getSubject(), req.currentPassword(), req.newPassword());
        return ResponseEntity.noContent().build();
    }
}
