import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { StoreProvider, useStore } from './mock/store'
import Login from './screens/Login'
import Dashboard from './screens/Dashboard'
import AssignmentList from './screens/AssignmentList'
import Courses from './screens/Courses'
import WeeklyPlan from './screens/WeeklyPlan'
import Commitments from './screens/Commitments'
import Reminders from './screens/Reminders'
import AssignmentForm from './screens/AssignmentForm'
import AssignmentDetail from './screens/AssignmentDetail'
import DailyChecklist from './screens/DailyChecklist'
import SubtaskSuggestions from './screens/SubtaskSuggestions'

// BR-12/US-20: every student page requires a valid session — the app starts
// on /login and bounces unauthenticated visitors there.
function Protected({ children }) {
  const { session, loading } = useStore()
  const location = useLocation()
  if (loading) return <main><p className="muted">Loading…</p></main>
  if (!session) return <Navigate to="/login" replace state={{ from: location }} />
  return children
}

export default function App() {
  return (
    <StoreProvider>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/" element={<Protected><Dashboard /></Protected>} />
        <Route path="/assignments" element={<Protected><AssignmentList /></Protected>} />
        <Route path="/assignments/new" element={<Protected><AssignmentForm /></Protected>} />
        <Route path="/assignments/:id" element={<Protected><AssignmentDetail /></Protected>} />
        <Route path="/assignments/:id/edit" element={<Protected><AssignmentForm /></Protected>} />
        <Route path="/assignments/:id/suggestions" element={<Protected><SubtaskSuggestions /></Protected>} />
        <Route path="/courses" element={<Protected><Courses /></Protected>} />
        <Route path="/plan" element={<Protected><WeeklyPlan /></Protected>} />
        <Route path="/plan/checklist" element={<Protected><DailyChecklist /></Protected>} />
        <Route path="/commitments" element={<Protected><Commitments /></Protected>} />
        <Route path="/reminders" element={<Protected><Reminders /></Protected>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </StoreProvider>
  )
}
