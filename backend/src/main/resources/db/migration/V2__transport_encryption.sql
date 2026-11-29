-- In-browser (transport) encryption of passwords and secret values.
-- Stored in the database so every backend instance behind a load balancer shares them.

CREATE TABLE transport_keys (
    key_id                VARCHAR(64)   PRIMARY KEY,
    public_key            VARCHAR(2048) NOT NULL,  -- RSA-3072, base64 X.509 SubjectPublicKeyInfo
    encrypted_private_key VARCHAR(8192) NOT NULL,  -- PKCS#8, encrypted with the vault master key (AES-256-GCM)
    created_at            TIMESTAMP(6) WITH TIME ZONE NOT NULL,
    expires_at            TIMESTAMP(6) WITH TIME ZONE NOT NULL
);

CREATE INDEX idx_transport_keys_created ON transport_keys (created_at);

-- Single-use nonces that have already been redeemed (replay protection).
-- Issued nonces are stateless (HMAC-signed); only redeemed ones are stored, until they expire.
CREATE TABLE used_nonces (
    nonce      VARCHAR(160) PRIMARY KEY,
    expires_at TIMESTAMP(6) WITH TIME ZONE NOT NULL
);

CREATE INDEX idx_used_nonces_expires ON used_nonces (expires_at);
