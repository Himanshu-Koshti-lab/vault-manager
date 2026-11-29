// Thin fetch wrapper for the admin API. The admin API never returns secret values.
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
  if (res.status === 401 && path !== '/api/auth/login') {
    onUnauthorized()
    throw new Error('Session expired, please log in again')
  }
  if (res.status === 204) return null
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new Error(data?.message || `Request failed (${res.status})`)
  return data
}

const app = (id) => `/api/admin/applications/${id}`

export const api = {
  login: (username, password) => request('POST', '/api/auth/login', { username, password }),
  changePassword: (currentPassword, newPassword) =>
    request('POST', '/api/auth/change-password', { currentPassword, newPassword }),

  listApps: () => request('GET', '/api/admin/applications'),
  getApp: (id) => request('GET', app(id)),
  createApp: (name, description) => request('POST', '/api/admin/applications', { name, description }),
  deleteApp: (id) => request('DELETE', app(id)),

  listSecrets: (id, env) => request('GET', `${app(id)}/envs/${env}/secrets`),
  createSecret: (id, env, key, value) => request('POST', `${app(id)}/envs/${env}/secrets`, { key, value }),
  updateSecret: (id, env, key, value) =>
    request('PUT', `${app(id)}/envs/${env}/secrets/${encodeURIComponent(key)}`, { value }),
  deleteSecret: (id, env, key) => request('DELETE', `${app(id)}/envs/${env}/secrets/${encodeURIComponent(key)}`),

  listCredentials: (id, env) => request('GET', `${app(id)}/envs/${env}/credentials`),
  createCredential: (id, env, label) => request('POST', `${app(id)}/envs/${env}/credentials`, { label }),
  toggleCredential: (id, clientId, enabled) =>
    request('PATCH', `${app(id)}/credentials/${encodeURIComponent(clientId)}`, { enabled }),
  revokeCredential: (id, clientId) => request('DELETE', `${app(id)}/credentials/${encodeURIComponent(clientId)}`),

  audit: (limit = 200) => request('GET', `/api/admin/audit?limit=${limit}`),
}

export const fmt = (ts) => (ts ? new Date(ts).toLocaleString() : '—')
