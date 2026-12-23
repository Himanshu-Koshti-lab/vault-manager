// Thin fetch wrapper for the admin API. The admin API never returns secret values, and passwords and
// secret values are encrypted in the browser before they are sent (see transportCrypto.js).
import { seal, transportContext } from './transportCrypto'

const BASE = import.meta.env.VITE_API_BASE_URL || ''
const TOKEN_KEY = 'vault.token'

export const tokenStore = {
  get: () => sessionStorage.getItem(TOKEN_KEY),
  set: (t) => sessionStorage.setItem(TOKEN_KEY, t),
  clear: () => sessionStorage.removeItem(TOKEN_KEY),
}

let onUnauthorized = () => {}
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn }

async function request(method, path, body) {
  const headers = { 'Content-Type': 'application/json' }
  const token = tokenStore.get()
  if (token) headers.Authorization = `Bearer ${token}`
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (res.status === 401 && path !== '/api/auth/login' && path !== '/api/auth/dev-login') {
    onUnauthorized()
    throw new Error('Session expired, please log in again')
  }
  if (res.status === 204) return null
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    const err = new Error(data?.message || `Request failed (${res.status})`)
    err.code = data?.code
    err.status = res.status
    throw err
  }
  return data
}

/**
 * Fetches the transport key + single-use nonce, encrypts `fields` and calls `send(payload)`.
 * If the key rotated or the nonce expired meanwhile, it retries once with a fresh key.
 */
async function sealed(context, fields, send) {
  for (let attempt = 0; ; attempt++) {
    const transport = await request('GET', '/api/auth/transport-key')
    const payload = await seal(transport, context, fields)
    try {
      return await send(payload)
    } catch (e) {
      const retryable = e.code === 'TRANSPORT_KEY_UNKNOWN' || e.code === 'TRANSPORT_NONCE_REJECTED'
      if (attempt === 0 && retryable) continue
      throw e
    }
  }
}

const app = (id) => `/api/admin/applications/${id}`

export const api = {
  login: (username, password) =>
    sealed(transportContext.login(username), { password },
      (payload) => request('POST', '/api/auth/login', { username, password: payload })),
  /** Profile "dev" only: { enabled, username } of the one-click admin sign-in, then the sign-in itself. */
  devLoginInfo: () => request('GET', '/api/auth/dev-login'),
  devLogin: () => request('POST', '/api/auth/dev-login'),
  changePassword: (username, currentPassword, newPassword) =>
    sealed(transportContext.changePassword(username), { currentPassword, newPassword },
      (payload) => request('POST', '/api/auth/change-password', { passwords: payload })),

  listApps: () => request('GET', '/api/admin/applications'),
  getApp: (id) => request('GET', app(id)),
  createApp: (name, description) => request('POST', '/api/admin/applications', { name, description }),
  deleteApp: (id) => request('DELETE', app(id)),

  listSecrets: (id, env) => request('GET', `${app(id)}/envs/${env}/secrets`),
  createSecret: (id, env, key, value) =>
    sealed(transportContext.secretCreate(id, env, key), { value },
      (payload) => request('POST', `${app(id)}/envs/${env}/secrets`, { key, value: payload })),
  updateSecret: (id, env, key, value) =>
    sealed(transportContext.secretUpdate(id, env, key), { value },
      (payload) => request('PUT', `${app(id)}/envs/${env}/secrets/${encodeURIComponent(key)}`, { value: payload })),
  deleteSecret: (id, env, key) => request('DELETE', `${app(id)}/envs/${env}/secrets/${encodeURIComponent(key)}`),

  listCredentials: (id, env) => request('GET', `${app(id)}/envs/${env}/credentials`),
  createCredential: (id, env, label) => request('POST', `${app(id)}/envs/${env}/credentials`, { label }),
  toggleCredential: (id, clientId, enabled) =>
    request('PATCH', `${app(id)}/credentials/${encodeURIComponent(clientId)}`, { enabled }),
  revokeCredential: (id, clientId) => request('DELETE', `${app(id)}/credentials/${encodeURIComponent(clientId)}`),

  /** { enabled, audience }: whether this vault accepts Kubernetes tokens. */
  kubernetesStatus: () => request('GET', '/api/admin/kubernetes'),
  listK8sAccess: (id, env) => request('GET', `${app(id)}/envs/${env}/kubernetes-access`),
  createK8sAccess: (id, env, namespace, serviceAccount) =>
    request('POST', `${app(id)}/envs/${env}/kubernetes-access`, { namespace, serviceAccount }),
  toggleK8sAccess: (id, ruleId, enabled) => request('PATCH', `${app(id)}/kubernetes-access/${ruleId}`, { enabled }),
  deleteK8sAccess: (id, ruleId) => request('DELETE', `${app(id)}/kubernetes-access/${ruleId}`),

  audit: (limit = 200) => request('GET', `/api/admin/audit?limit=${limit}`),
  auditPage: (filters) => {
    const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v !== '' && v != null))
    return request('GET', `/api/admin/audit/page?${qs}`)
  },
}

export const fmt = (ts) => (ts ? new Date(ts).toLocaleString() : '—')
