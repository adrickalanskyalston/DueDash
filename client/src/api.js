// Live API client — the browser talks ONLY to Express; never to Supabase.
// Session tokens live in localStorage and are sent as Bearer credentials.
// On 401 the client tries one refresh, then forces re-login.
const API = import.meta.env.VITE_API_URL || 'http://localhost:3001'
const LS_KEY = 'duedash.session'

export const loadSession = () => {
  try { return JSON.parse(localStorage.getItem(LS_KEY)) } catch { return null }
}
export const saveSession = (s) =>
  s ? localStorage.setItem(LS_KEY, JSON.stringify(s)) : localStorage.removeItem(LS_KEY)

async function raw(method, path, body, token) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const payload = await res.json().catch(() => ({}))
  return { res, payload }
}

async function request(method, path, body, { retry = true } = {}) {
  const session = loadSession()
  let { res, payload } = await raw(method, path, body, session?.access_token)

  if (res.status === 401 && retry && session?.refresh_token) {
    // Attempt one token refresh, then retry the original call.
    const r = await raw('POST', '/api/auth/refresh', { refresh_token: session.refresh_token })
    if (r.res.ok) {
      saveSession({ ...session, ...r.payload })
      ;({ res, payload } = await raw(method, path, body, r.payload.access_token))
    }
  }
  if (!res.ok) {
    const err = new Error(payload.error || `HTTP ${res.status}`)
    err.status = res.status
    throw err
  }
  return payload
}

export const apiGet = (path) => request('GET', path)
export const apiPost = (path, body) => request('POST', path, body)
export const apiPatch = (path, body) => request('PATCH', path, body)
export const apiDelete = (path, body) => request('DELETE', path, body)

// Login is the only unauthenticated call.
export const apiLogin = (email, password) =>
  raw('POST', '/api/auth/login', { email, password }).then(({ res, payload }) => {
    if (!res.ok) throw new Error(payload.error || `HTTP ${res.status}`)
    return payload
  })
