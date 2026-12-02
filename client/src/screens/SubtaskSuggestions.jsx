import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useStore } from '../mock/store'
import Nav from '../components/Nav'

// US-04/US-13 + Level 3 AT-10: reached only via "Request subtask suggestions"
// on the detail screen. The student picks the assignment TYPE (transient UI
// selection — spec §3.2 PROPOSED, no AI dependency) and gets an editable
// draft; accept keeps the steps, decline drops them.
const TEMPLATES = {
  paper: [
    { title: 'Pick topic and gather 3+ sources', estimated_minutes: 45 },
    { title: 'Write outline and thesis', estimated_minutes: 40 },
    { title: 'Draft body sections', estimated_minutes: 120 },
    { title: 'Citations + revise final draft', estimated_minutes: 60 },
  ],
  exam: [
    { title: 'List topics covered on the exam', estimated_minutes: 20 },
    { title: 'Review notes and key readings', estimated_minutes: 90 },
    { title: 'Work practice problems / past exams', estimated_minutes: 90 },
    { title: 'Self-quiz weak areas before the exam', estimated_minutes: 45 },
  ],
  presentation: [
    { title: 'Outline key points', estimated_minutes: 30 },
    { title: 'Build slides / visuals', estimated_minutes: 60 },
    { title: 'Rehearse and time the talk', estimated_minutes: 40 },
  ],
  general: [
    { title: 'Outline / gather materials', estimated_minutes: 20 },
    { title: 'Complete first working draft', estimated_minutes: 60 },
    { title: 'Review and revise', estimated_minutes: 30 },
  ],
}

export default function SubtaskSuggestions() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { data, actions } = useStore()

  const a = data.assignments.find((x) => x.assignment_id === id)
  const [type, setType] = useState('general')
  const [steps, setSteps] = useState(TEMPLATES.general)
  const [declined, setDeclined] = useState(false)

  if (!a) return <main><Nav /><p>Assignment not found.</p></main>

  const pickType = (t) => { setType(t); setSteps(TEMPLATES[t].map((s) => ({ ...s }))) }
  const setStep = (i, patch) =>
    setSteps((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)))

  const accept = () => {
    const kept = steps.filter((s) => s.title.trim())
    if (kept.length) {
      actions.addSubtasks(id, kept.map((s) => ({
        title: s.title.trim(),
        estimated_minutes: s.estimated_minutes === '' ? null : Number(s.estimated_minutes),
        due_at: s.due_at ? new Date(s.due_at).toISOString() : null,
      })))
    }
    navigate(`/assignments/${id}`)
  }

  const decline = () => { setDeclined(true); setTimeout(() => navigate(`/assignments/${id}`), 600) }

  return (
    <main>
      <Nav />
      <h1>Subtask Suggestions</h1>
      <p className="muted">
        Requested for “{a.title}”. Pick an assignment type — templates differ
        for papers, exams, presentations, and general work.
      </p>

      <div className="card">
        <div className="row">
          <span>Type:</span>
          {Object.keys(TEMPLATES).map((t) => (
            <button key={t} className="small" disabled={t === type} onClick={() => pickType(t)}>
              {t}
            </button>
          ))}
        </div>
      </div>

      <div className="card">
        {declined && <p className="muted">Declined — nothing was added.</p>}
        {!declined && steps.map((s, i) => (
          <div className="row" key={i}>
            <input style={{ flex: 2 }} value={s.title} onChange={(e) => setStep(i, { title: e.target.value })} />
            <input style={{ width: '5rem' }} type="number" min="0" value={s.estimated_minutes}
              onChange={(e) => setStep(i, { estimated_minutes: e.target.value })} placeholder="min" />
            <input style={{ width: '11rem' }} type="datetime-local" value={s.due_at}
              onChange={(e) => setStep(i, { due_at: e.target.value })} title="optional due date" />
          </div>
        ))}
        {!declined && (
          <div className="nav-links">
            <button className="primary" onClick={accept}>Accept — add these steps</button>
            <button onClick={decline}>Decline all</button>
          </div>
        )}
      </div>
      <p className="muted">Declined suggestions add nothing; accepted steps become editable subtasks.</p>
    </main>
  )
}
