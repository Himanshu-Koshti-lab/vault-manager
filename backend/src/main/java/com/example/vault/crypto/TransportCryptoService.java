package com.example.vault.crypto;

import com.example.vault.config.VaultProperties;
import com.example.vault.web.ApiException;
import com.example.vault.web.dto.Dtos.EncryptedPayload;
import com.example.vault.web.dto.Dtos.TransportKeyResponse;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.OAEPParameterSpec;
import javax.crypto.spec.PSource;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.security.spec.MGF1ParameterSpec;
import java.security.spec.PKCS8EncodedKeySpec;
import java.security.spec.X509EncodedKeySpec;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

/**
 * In-browser ("transport") encryption of passwords and secret values.
 *
 * Protocol (scheme RSA-OAEP-256+A256GCM):
 *  1. Client calls GET /api/auth/transport-key and gets {keyId, publicKey (RSA-3072 SPKI), nonce}.
 *  2. Client generates a random AES-256 key and encrypts JSON {"nonce": ..., <fields>} with AES-GCM
 *     (12-byte IV, 128-bit tag), using the TransportContext string of the target as AAD.
 *  3. Client wraps the AES key with RSA-OAEP (SHA-256, MGF1-SHA-256) and sends
 *     {keyId, encryptedKey, iv, ciphertext} (all base64).
 *  4. Server unwraps, decrypts with the AAD it computes itself, and redeems the nonce exactly once.
 *
 * Key pairs live in the database (private key encrypted with the master key) so all instances behind
 * a load balancer share them. Nonces are stateless HMAC tokens; only redeemed ones are stored.
 */
@Service
public class TransportCryptoService {
    public static final String SCHEME = "RSA-OAEP-256+A256GCM";
    public static final String CODE_KEY_UNKNOWN = "TRANSPORT_KEY_UNKNOWN";
    public static final String CODE_NONCE_REJECTED = "TRANSPORT_NONCE_REJECTED";
    public static final String CODE_DECRYPT_FAILED = "TRANSPORT_DECRYPT_FAILED";

    private static final Logger log = LoggerFactory.getLogger(TransportCryptoService.class);
    private static final OAEPParameterSpec OAEP_SHA256 =
            new OAEPParameterSpec("SHA-256", "MGF1", MGF1ParameterSpec.SHA256, PSource.PSpecified.DEFAULT);
    private static final Base64.Encoder B64 = Base64.getEncoder();
    private static final Base64.Decoder B64D = Base64.getDecoder();
    private static final Base64.Encoder B64URL = Base64.getUrlEncoder().withoutPadding();

    private final JdbcTemplate jdbc;
    private final SecretCipher cipher;
    private final ObjectMapper mapper;
    private final Duration rotation;
    private final Duration nonceTtl;
    private final byte[] nonceMacKey;
    private final SecureRandom random = new SecureRandom();
    private final Map<String, KeyEntry> cache = new ConcurrentHashMap<>();
    private volatile KeyEntry current;

    record KeyEntry(String keyId, String publicKeyB64, PrivateKey privateKey, Instant createdAt, Instant expiresAt) {}

    public TransportCryptoService(JdbcTemplate jdbc, SecretCipher cipher, ObjectMapper mapper, VaultProperties props) {
        this.jdbc = jdbc;
        this.cipher = cipher;
        this.mapper = mapper;
        this.rotation = Duration.ofHours(props.transport().keyRotationHours());
        this.nonceTtl = Duration.ofSeconds(props.transport().nonceTtlSeconds());
        // Derived from the master key so every instance signs/verifies nonces with the same key.
        this.nonceMacKey = hmac(Base64.getDecoder().decode(props.masterKey()), "vault-transport-nonce-key".getBytes(StandardCharsets.UTF_8));
    }

    // ------------------------------------------------------------------ public API

    /** Current public key plus a fresh single-use nonce. */
    public TransportKeyResponse issue() {
        KeyEntry key = currentKey();
        Instant expires = Instant.now().plus(nonceTtl);
        return new TransportKeyResponse(key.keyId(), SCHEME, key.publicKeyB64(), newNonce(expires), expires);
    }

    /**
     * Decrypts a payload for the given context, redeems its nonce and returns the requested fields.
     * Every listed field must be present and a string.
     */
    public Map<String, String> open(EncryptedPayload payload, String context, String... fields) {
        if (payload == null) throw ApiException.badRequest("Encrypted payload required");
        KeyEntry key = findKey(payload.keyId());
        if (key == null) {
            throw new ApiException(HttpStatus.CONFLICT, CODE_KEY_UNKNOWN, "Unknown or expired transport key; fetch a new one and retry");
        }

        JsonNode body;
        try {
            Cipher rsa = Cipher.getInstance("RSA/ECB/OAEPPadding");
            rsa.init(Cipher.DECRYPT_MODE, key.privateKey(), OAEP_SHA256);
            byte[] aesKey = rsa.doFinal(B64D.decode(payload.encryptedKey()));
            if (aesKey.length != 32) throw new GeneralSecurityException("AES key must be 256 bits");

            byte[] iv = B64D.decode(payload.iv());
            if (iv.length != 12) throw new GeneralSecurityException("IV must be 12 bytes");
            Cipher gcm = Cipher.getInstance("AES/GCM/NoPadding");
            gcm.init(Cipher.DECRYPT_MODE, new SecretKeySpec(aesKey, "AES"), new GCMParameterSpec(128, iv));
            gcm.updateAAD(context.getBytes(StandardCharsets.UTF_8));
            byte[] plain = gcm.doFinal(B64D.decode(payload.ciphertext()));
            body = mapper.readTree(plain);
            Arrays.fill(plain, (byte) 0);
            Arrays.fill(aesKey, (byte) 0);
        } catch (GeneralSecurityException | IllegalArgumentException | tools.jackson.core.JacksonException e) {
            // Wrong key, tampered data, or a payload built for a different target (AAD mismatch).
            throw new ApiException(HttpStatus.BAD_REQUEST, CODE_DECRYPT_FAILED,
                    "Encrypted payload could not be decrypted (tampered, or made for a different target)");
        }

        if (body == null || !body.isObject() || !body.path("nonce").isTextual()) {
            throw ApiException.badRequest("Encrypted payload has no nonce");
        }
        redeemNonce(body.get("nonce").asString());

        Map<String, String> out = new LinkedHashMap<>();
        for (String f : fields) {
            JsonNode v = body.get(f);
            if (v == null || !v.isTextual()) throw ApiException.badRequest("Encrypted payload is missing '" + f + "'");
            out.put(f, v.asString());
        }
        return out;
    }

    // ------------------------------------------------------------------ keys

    private KeyEntry currentKey() {
        KeyEntry k = current;
        if (k != null && k.createdAt().plus(rotation).isAfter(Instant.now())) return k;
        synchronized (this) {
            k = current;
            if (k != null && k.createdAt().plus(rotation).isAfter(Instant.now())) return k;
            // Another instance may already have created a fresh key: reuse it.
            k = jdbc.query("select key_id from transport_keys where created_at > ? order by created_at desc limit 1",
                            (rs, i) -> rs.getString(1), Timestamp.from(Instant.now().minus(rotation)))
                    .stream().findFirst().map(this::findKey).orElse(null);
            if (k == null) k = createKey();
            current = k;
            return k;
        }
    }

    private KeyEntry findKey(String keyId) {
        if (keyId == null || keyId.isBlank()) return null;
        KeyEntry k = cache.get(keyId);
        if (k == null) {
            k = jdbc.query("select key_id, public_key, encrypted_private_key, created_at, expires_at from transport_keys where key_id = ?",
                    (rs, i) -> new KeyEntry(rs.getString(1), rs.getString(2),
                            decodePrivate(rs.getString(1), rs.getString(3)),
                            rs.getTimestamp(4).toInstant(), rs.getTimestamp(5).toInstant()), keyId)
                    .stream().findFirst().orElse(null);
            if (k != null) cache.put(keyId, k);
        }
        if (k != null && k.expiresAt().isBefore(Instant.now())) {
            cache.remove(keyId);
            return null;
        }
        return k;
    }

    private KeyEntry createKey() {
        try {
            KeyPairGenerator gen = KeyPairGenerator.getInstance("RSA");
            gen.initialize(3072, random);
            KeyPair pair = gen.generateKeyPair();
            byte[] idBytes = new byte[12];
            random.nextBytes(idBytes);
            String keyId = "tk_" + B64URL.encodeToString(idBytes);
            String pub = B64.encodeToString(pair.getPublic().getEncoded());
            String encPriv = cipher.encrypt(B64.encodeToString(pair.getPrivate().getEncoded()), "transport-key|" + keyId);
            Instant now = Instant.now();
            // Valid for decryption a little longer than it is handed out, so in-flight forms still work.
            Instant expires = now.plus(rotation).plus(Duration.ofHours(1));
            jdbc.update("insert into transport_keys (key_id, public_key, encrypted_private_key, created_at, expires_at) values (?,?,?,?,?)",
                    keyId, pub, encPriv, Timestamp.from(now), Timestamp.from(expires));
            log.info("Generated transport key {} (RSA-3072), handed out until {}", keyId, now.plus(rotation));
            KeyEntry k = new KeyEntry(keyId, pub, pair.getPrivate(), now, expires);
            cache.put(keyId, k);
            return k;
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("Could not generate transport key", e);
        }
    }

    private PrivateKey decodePrivate(String keyId, String encrypted) {
        try {
            byte[] der = B64D.decode(cipher.decrypt(encrypted, "transport-key|" + keyId));
            return KeyFactory.getInstance("RSA").generatePrivate(new PKCS8EncodedKeySpec(der));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("Could not load transport key " + keyId, e);
        }
    }

    /** Exposed for tests and tools that need to build payloads. */
    public static PublicKey parsePublicKey(String b64) throws GeneralSecurityException {
        return KeyFactory.getInstance("RSA").generatePublic(new X509EncodedKeySpec(B64D.decode(b64)));
    }

    // ------------------------------------------------------------------ nonces

    /** nonce = base64url(16 random bytes) "." expiryEpochSeconds "." base64url(HMAC-SHA256) */
    private String newNonce(Instant expires) {
        byte[] r = new byte[16];
        random.nextBytes(r);
        String body = B64URL.encodeToString(r) + "." + expires.getEpochSecond();
        return body + "." + B64URL.encodeToString(hmac(nonceMacKey, body.getBytes(StandardCharsets.UTF_8)));
    }

    private void redeemNonce(String nonce) {
        String[] parts = nonce.split("\\.");
        if (parts.length != 3 || nonce.length() > 160) throw nonceRejected("malformed");
        String body = parts[0] + "." + parts[1];
        byte[] expected = hmac(nonceMacKey, body.getBytes(StandardCharsets.UTF_8));
        byte[] given;
        try {
            given = Base64.getUrlDecoder().decode(parts[2]);
        } catch (IllegalArgumentException e) {
            throw nonceRejected("malformed");
        }
        if (!MessageDigest.isEqual(expected, given)) throw nonceRejected("invalid signature");
        Instant expires;
        try {
            expires = Instant.ofEpochSecond(Long.parseLong(parts[1]));
        } catch (NumberFormatException e) {
            throw nonceRejected("malformed");
        }
        if (expires.isBefore(Instant.now())) throw nonceRejected("expired");
        try {
            jdbc.update("insert into used_nonces (nonce, expires_at) values (?, ?)", nonce, Timestamp.from(expires));
        } catch (DuplicateKeyException e) {
            log.warn("Replayed transport nonce rejected");
            throw nonceRejected("already used");
        }
    }

    private static ApiException nonceRejected(String why) {
        return new ApiException(HttpStatus.CONFLICT, CODE_NONCE_REJECTED, "Request nonce rejected (" + why + "); fetch a new one and retry");
    }

    // ------------------------------------------------------------------ housekeeping

    @Scheduled(fixedDelayString = "PT10M", initialDelayString = "PT1M")
    public void cleanup() {
        Timestamp now = Timestamp.from(Instant.now());
        int nonces = jdbc.update("delete from used_nonces where expires_at < ?", now);
        int keys = jdbc.update("delete from transport_keys where expires_at < ?", now);
        cache.values().removeIf(k -> k.expiresAt().isBefore(Instant.now()));
        if (nonces + keys > 0) log.debug("Transport cleanup: {} nonces, {} keys removed", nonces, keys);
    }

    private static byte[] hmac(byte[] key, byte[] data) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key, "HmacSHA256"));
            return mac.doFinal(data);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }
}
