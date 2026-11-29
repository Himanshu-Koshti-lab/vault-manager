// In-browser encryption of passwords and secret values before they are sent to the vault.
// Scheme RSA-OAEP-256+A256GCM - must match backend TransportCryptoService / TransportContext.
// See docs/encryption-and-https.md for the protocol.

const encoder = new TextEncoder()
const PREFIX = 'vault-transport:v1|'

/** Additional authenticated data: binds a payload to exactly one target. */
export const transportContext = {
  login: (username) => `${PREFIX}login|${username}`,
  changePassword: (username) => `${PREFIX}change-password|${username}`,
  secretCreate: (appId, env, key) => `${PREFIX}secret-create|${appId}|${env}|${key}`,
  secretUpdate: (appId, env, key) => `${PREFIX}secret-update|${appId}|${env}|${key}`,
}

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer)
  let s = ''
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i])
  return btoa(s)
}

function fromBase64(b64) {
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
}

/** Web Crypto only exists on HTTPS pages (and on localhost). */
export function assertSecureContext() {
  if (!window.isSecureContext || !window.crypto?.subtle) {
    throw new Error('This page must be opened over HTTPS so passwords and secrets can be encrypted in your browser.')
  }
}

/**
 * Encrypts `fields` for `context` with the server's transport key.
 * @param transport {keyId, publicKey, nonce} from GET /api/auth/transport-key
 * @returns {keyId, encryptedKey, iv, ciphertext} - nothing in it is readable without the server's private key
 */
export async function seal(transport, context, fields) {
  assertSecureContext()
  const subtle = window.crypto.subtle
  const publicKey = await subtle.importKey('spki', fromBase64(transport.publicKey),
    { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt'])

  // A fresh AES-256 key for every payload.
  const aesKey = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt'])
  const iv = window.crypto.getRandomValues(new Uint8Array(12))
  const plaintext = encoder.encode(JSON.stringify({ ...fields, nonce: transport.nonce }))
  const ciphertext = await subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encoder.encode(context), tagLength: 128 }, aesKey, plaintext)

  const rawKey = await subtle.exportKey('raw', aesKey)
  const encryptedKey = await subtle.encrypt({ name: 'RSA-OAEP' }, publicKey, rawKey)

  return { keyId: transport.keyId, encryptedKey: toBase64(encryptedKey), iv: toBase64(iv), ciphertext: toBase64(ciphertext) }
}
