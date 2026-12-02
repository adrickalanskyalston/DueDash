import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../mock/store'

// NEW PAGE (instructor-required): real email/password sign-in against
// Supabase Auth via the API. Invalid credentials show an inline error.
export default function Login() {
  const { actions } = useStore()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      await actions.login(email.trim(), password)
      navigate('/', { replace: true })
    } catch (e2) {
      setError(e2.message || 'Sign-in failed. Check your email and password.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main style={{ maxWidth: 420, margin: '4rem auto' }}>
      <h1>DueDash</h1>
      <p className="muted">Sign in to view your coursework</p>

      <div className="card">
        <form onSubmit={submit}>
          <label><span>Email address</span>
            <input type="email" required autoComplete="username" value={email}
              onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label><span>Password</span>
            <input type="password" required autoComplete="current-password" value={password}
              onChange={(e) => setPassword(e.target.value)} />
          </label>
          {error && <div className="error">{error}</div>}
          <button className="primary" type="submit" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </div>
      <p className="muted">Student accounts only — demo credentials are provided to the instructor separately.</p>
    </main>
  )
}
