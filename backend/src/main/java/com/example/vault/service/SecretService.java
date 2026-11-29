package com.example.vault.service;

import com.example.vault.crypto.SecretCipher;
import com.example.vault.domain.Environment;
import com.example.vault.domain.Secret;
import com.example.vault.domain.VaultApplication;
import com.example.vault.repository.SecretRepository;
import com.example.vault.web.ApiException;
import com.example.vault.web.dto.Dtos.SecretBundle;
import com.example.vault.web.dto.Dtos.SecretMetadata;
import com.example.vault.web.dto.Dtos.SecretValue;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;

@Service
public class SecretService {
    private final SecretRepository secrets;
    private final SecretCipher cipher;
    private final AuditService audit;

    public SecretService(SecretRepository secrets, SecretCipher cipher, AuditService audit) {
        this.secrets = secrets;
        this.cipher = cipher;
        this.audit = audit;
    }

    // ------------------------------------------------------------------ admin side (write-only)

    @Transactional(readOnly = true)
    public List<SecretMetadata> listMetadata(VaultApplication app, Environment env) {
        return secrets.findByApplicationAndEnvironmentOrderByKeyAsc(app, env).stream().map(this::meta).toList();
    }

    @Transactional
    public SecretMetadata create(VaultApplication app, Environment env, String key, String value, String actor) {
        if (secrets.findByApplicationAndEnvironmentAndKey(app, env, key).isPresent()) {
            throw ApiException.conflict("Secret '" + key + "' already exists in " + env.slug() + "; update it instead");
        }
        Secret s = secrets.save(new Secret(app, env, key, encrypt(app, env, key, value), actor));
        audit.admin(actor, "SECRET_CREATED", app.getName(), env, "key=" + key);
        return meta(s);
    }

    @Transactional
    public SecretMetadata update(VaultApplication app, Environment env, String key, String value, String actor) {
        Secret s = secrets.findByApplicationAndEnvironmentAndKey(app, env, key)
                .orElseThrow(() -> ApiException.notFound("Secret '" + key + "'"));
        s.rotate(encrypt(app, env, key, value), actor);
        audit.admin(actor, "SECRET_UPDATED", app.getName(), env, "key=" + key + ", version=" + s.getVersion());
        return meta(s);
    }

    @Transactional
    public void delete(VaultApplication app, Environment env, String key, String actor) {
        Secret s = secrets.findByApplicationAndEnvironmentAndKey(app, env, key)
                .orElseThrow(() -> ApiException.notFound("Secret '" + key + "'"));
        secrets.delete(s);
        audit.admin(actor, "SECRET_DELETED", app.getName(), env, "key=" + key);
    }

    // ------------------------------------------------------------------ client side (read)

    /** Returns decrypted secrets. If keys is null/empty, returns every secret of the app/env. */
    @Transactional(readOnly = true)
    public SecretBundle fetch(VaultApplication app, Environment env, Collection<String> keys, String clientId) {
        List<Secret> found = (keys == null || keys.isEmpty())
                ? secrets.findByApplicationAndEnvironmentOrderByKeyAsc(app, env)
                : secrets.findByApplicationAndEnvironmentAndKeyIn(app, env, new HashSet<>(keys));
        Map<String, String> out = new TreeMap<>();
        for (Secret s : found) out.put(s.getKey(), decrypt(s));
        List<String> missing = keys == null ? List.of()
                : keys.stream().filter(k -> !out.containsKey(k)).distinct().toList();
        audit.client(clientId, "SECRETS_READ", app.getName(), env,
                "keys=" + String.join(",", out.keySet()) + (missing.isEmpty() ? "" : ", missing=" + String.join(",", missing)));
        return new SecretBundle(app.getName(), env.slug(), out, missing);
    }

    @Transactional(readOnly = true)
    public SecretValue fetchOne(VaultApplication app, Environment env, String key, String clientId) {
        Secret s = secrets.findByApplicationAndEnvironmentAndKey(app, env, key)
                .orElseThrow(() -> ApiException.notFound("Secret '" + key + "'"));
        audit.client(clientId, "SECRET_READ", app.getName(), env, "key=" + key);
        return new SecretValue(app.getName(), env.slug(), key, decrypt(s), s.getVersion());
    }

    // ------------------------------------------------------------------ helpers

    private String encrypt(VaultApplication app, Environment env, String key, String value) {
        return cipher.encrypt(value, SecretCipher.aad(app.getName(), env.name(), key));
    }

    private String decrypt(Secret s) {
        return cipher.decrypt(s.getEncryptedValue(),
                SecretCipher.aad(s.getApplication().getName(), s.getEnvironment().name(), s.getKey()));
    }

    private SecretMetadata meta(Secret s) {
        return new SecretMetadata(s.getKey(), s.getVersion(), s.getCreatedAt(), s.getUpdatedAt(), s.getUpdatedBy());
    }
}
