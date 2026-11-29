package com.example.vault.crypto;

import com.example.vault.config.VaultProperties;
import org.springframework.stereotype.Component;

import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Base64;

/**
 * AES-256-GCM encryption for secret values.
 *
 * Why not BCrypt for the values? BCrypt is a one-way hash: once a value is hashed it can never be
 * read back, so client applications could never retrieve their secrets. BCrypt is therefore used
 * for things that only need to be *verified* (admin password, client secrets), while secret values
 * are encrypted with a master key so they can be decrypted for authorised clients only.
 *
 * Stored format: base64( 12-byte IV || ciphertext+tag ). The (application, environment, key)
 * tuple is bound in as AAD so a ciphertext cannot be copied to another key/env/app.
 */
@Component
public class SecretCipher {
    private static final String ALGORITHM = "AES/GCM/NoPadding";
    private static final int IV_BYTES = 12;
    private static final int TAG_BITS = 128;

    private final SecretKey key;
    private final SecureRandom random = new SecureRandom();

    public SecretCipher(VaultProperties props) {
        byte[] raw = Base64.getDecoder().decode(props.masterKey());
        if (raw.length != 32) {
            throw new IllegalStateException("vault.master-key must be 32 bytes (base64 encoded). Generate one with: openssl rand -base64 32");
        }
        this.key = new SecretKeySpec(raw, "AES");
    }

    public String encrypt(String plainText, String associatedData) {
        try {
            byte[] iv = new byte[IV_BYTES];
            random.nextBytes(iv);
            Cipher cipher = Cipher.getInstance(ALGORITHM);
            cipher.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, iv));
            cipher.updateAAD(associatedData.getBytes(StandardCharsets.UTF_8));
            byte[] ct = cipher.doFinal(plainText.getBytes(StandardCharsets.UTF_8));
            return Base64.getEncoder().encodeToString(ByteBuffer.allocate(iv.length + ct.length).put(iv).put(ct).array());
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("Failed to encrypt secret", e);
        }
    }

    public String decrypt(String stored, String associatedData) {
        try {
            byte[] all = Base64.getDecoder().decode(stored);
            Cipher cipher = Cipher.getInstance(ALGORITHM);
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, all, 0, IV_BYTES));
            cipher.updateAAD(associatedData.getBytes(StandardCharsets.UTF_8));
            return new String(cipher.doFinal(all, IV_BYTES, all.length - IV_BYTES), StandardCharsets.UTF_8);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("Failed to decrypt secret (wrong master key or tampered data)", e);
        }
    }

    public static String aad(String applicationName, String environment, String secretKey) {
        return applicationName + "|" + environment + "|" + secretKey;
    }
}
