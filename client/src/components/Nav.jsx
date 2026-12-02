import { Link, NavLink, useNavigate } from 'react-router-dom'
import { useStore } from '../mock/store'

// Persistent navigation on every authenticated page (AT-01): the five main
// sections + commitments/reminders, plus a visible Sign out control.
export default function Nav() {
  const { actions, data } = useStore()
  const navigate = useNavigate()
  const signOut = async () => { await actions.logout(); navigate('/login', { replace: true }) }

  return (
    <nav className="nav-links" style={{ justifyContent: 'space-between', marginBottom: '0.5rem' }}>
      <span>
        <NavLink to="/" end>Dashboard</NavLink>{' '}
        <NavLink to="/assignments">Assignments</NavLink>{' '}
        <NavLink to="/courses">Courses</NavLink>{' '}
        <NavLink to="/plan">Weekly Plan</NavLink>{' '}
        <NavLink to="/plan/checklist">Daily Checklist</NavLink>{' '}
        <NavLink to="/commitments">Commitments</NavLink>{' '}
        <NavLink to="/reminders">Reminders</NavLink>
      </span>
      <span>
        <span className="muted">{data.student?.display_name}</span>{' '}
        <Link to="/login" onClick={(e) => { e.preventDefault(); signOut() }}>Sign out</Link>
      </span>
    </nav>
  )
}
