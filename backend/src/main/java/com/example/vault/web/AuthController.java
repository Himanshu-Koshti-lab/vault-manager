package com.example.vault.web;

import com.example.vault.crypto.TransportContext;
import com.example.vault.crypto.TransportCryptoService;
import com.example.vault.service.AdminAuthService;
import com.example.vault.web.dto.Dtos.ChangePasswordRequest;
import com.example.vault.web.dto.Dtos.LoginRequest;
import com.example.vault.web.dto.Dtos.LoginResponse;
import com.example.vault.web.dto.Dtos.TransportKeyResponse;
import org.springframework.http.CacheControl;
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
    private final TransportCryptoService transport;

    public AuthController(AdminAuthService auth, TransportCryptoService transport) {
        this.auth = auth;
        this.transport = transport;
    }

    /** Public key + single-use nonce for encrypting a password or secret value in the browser. */
    @GetMapping("/transport-key")
    public ResponseEntity<TransportKeyResponse> transportKey() {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(transport.issue());
    }

    @PostMapping("/login")
    public LoginResponse login(@Valid @RequestBody LoginRequest req) {
        String password = transport.open(req.password(), TransportContext.login(req.username()), "password").get("password");
        return auth.login(req.username(), password);
    }

    /** Whether the sign-in page offers the one-click admin sign-in (profile "dev"), and as whom. */
    @GetMapping("/dev-login")
    public Map<String, Object> devLoginInfo() {
        return auth.devLoginEnabled()
                ? Map.of("enabled", true, "username", auth.devLoginUsername())
                : Map.of("enabled", false);
    }

    @PostMapping("/dev-login")
    public LoginResponse devLogin() {
        return auth.devLogin();
    }

    @GetMapping("/me")
    public Map<String, Object> me(@AuthenticationPrincipal Jwt jwt) {
        return Map.of("username", jwt.getSubject(), "expiresAt", jwt.getExpiresAt());
    }

    @PostMapping("/change-password")
    public ResponseEntity<Void> changePassword(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody ChangePasswordRequest req) {
        Map<String, String> p = transport.open(req.passwords(), TransportContext.changePassword(jwt.getSubject()),
                "currentPassword", "newPassword");
        String next = p.get("newPassword");
        if (next.length() < 8 || next.length() > 128) throw ApiException.badRequest("newPassword: must be 8-128 characters");
        auth.changePassword(jwt.getSubject(), p.get("currentPassword"), next);
        return ResponseEntity.noContent().build();
    }
}
