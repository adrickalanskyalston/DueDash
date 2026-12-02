import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useStore } from '../mock/store'
import Nav from '../components/Nav'

const toLocal = (iso) => {
  const d = new Date(iso)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

// One shared form for both Add and Edit modes (site map: "Add/Edit Assignment").
// AT-04: title and due DATE are required; the exact due time is optional —
// omitting it stores a documented end-of-day date-only due (due_date_only).
export default function AssignmentForm() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { data, actions } = useStore()

  const existing = id ? data.assignments.find((a) => a.assignment_id === id) : null
  const mode = existing ? 'edit' : 'add'

  const [form, setForm] = useState(() =>
    existing
      ? {
          title: existing.title, course_id: existing.course_id,
          due_date: (existing.due_at ?? '').slice(0, 10),
          due_time: existing.due_date_only ? '' : toLocal(existing.due_at).slice(11),
          estimated_minutes: String(existing.estimated_minutes),
          estimate_note: existing.estimate_note ?? '',
        }
      : { title: '', course_id: '', due_date: '', due_time: '', estimated_minutes: '', estimate_note: '' }
  )
  const [errors, setErrors] = useState({})

  const submit = async (e) => {
    e.preventDefault()
    const errs = {}
    const minutes = Number(form.estimated_minutes)
    if (!form.title.trim()) errs.title = 'Title is required.'
    if (!form.course_id) errs.course_id = 'Pick a course — assignments must belong to one (BR-01).'
    if (!form.due_date) errs.due_date = 'Due date is required.'
    if (form.estimated_minutes === '' || Number.isNaN(minutes) || minutes < 0)
      errs.estimated_minutes = 'Estimated time must be a number ≥ 0.'
    setErrors(errs)
    if (Object.keys(errs).length) return

    const dateOnly = !form.due_time
    const fields = {
      title: form.title.trim(),
      course_id: form.course_id,
      due_date_only: dateOnly,
      // date-only → YYYY-MM-DD; API stores 23:59:59 in the student's tz.
      due_at: dateOnly ? form.due_date : new Date(`${form.due_date}T${form.due_time}`).toISOString(),
      estimated_minutes: minutes,
      estimate_note: form.estimate_note.trim() || null,
    }
    try {
      if (mode === 'edit') {
        await actions.updateAssignment(id, fields)
        navigate(`/assignments/${id}`)
      } else {
        const newId = await actions.addAssignment(fields)
        navigate(`/assignments/${newId}`)
      }
    } catch (e2) {
      setErrors({ form: `Save failed: ${e2.message}` })
    }
  }

  return (
    <main>
      <Nav />
      <h1>Add/Edit Assignment</h1>
      <p className="muted">{mode === 'edit' ? 'Editing' : 'Adding'} — same shared form for both modes.</p>

      <div className="card">
        <form onSubmit={submit}>
          <label><span>Title *</span>
            <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            {errors.title && <div className="error">{errors.title}</div>}
          </label>
          <label><span>Course *</span>
            <select value={form.course_id} onChange={(e) => setForm({ ...form, course_id: e.target.value })}>
              <option value="">— choose —</option>
              {data.courses.filter((c) => !c.is_archived).map((c) => (
                <option key={c.course_id} value={c.course_id}>{c.course_name} ({c.course_number})</option>
              ))}
            </select>
            {errors.course_id && <div className="error">{errors.course_id}</div>}
          </label>
          <label><span>Due date *</span>
            <input type="date" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} />
            {errors.due_date && <div className="error">{errors.due_date}</div>}
          </label>
          <label><span>Exact due time <span className="muted">(optional — blank means end of day)</span></span>
            <input type="time" value={form.due_time} onChange={(e) => setForm({ ...form, due_time: e.target.value })} />
          </label>
          <label><span>Estimated time (minutes) *</span>
            <input type="number" min="0" value={form.estimated_minutes} onChange={(e) => setForm({ ...form, estimated_minutes: e.target.value })} />
            {errors.estimated_minutes && <div className="error">{errors.estimated_minutes}</div>}
          </label>
          <label><span>Note (optional)</span>
            <textarea rows="2" value={form.estimate_note} onChange={(e) => setForm({ ...form, estimate_note: e.target.value })} placeholder="e.g. why the estimate might be off" />
          </label>
          {errors.form && <div className="error">{errors.form}</div>}
          <button className="primary" type="submit">{mode === 'edit' ? 'Save changes' : 'Add assignment'}</button>
        </form>
      </div>
    </main>
  )
}
