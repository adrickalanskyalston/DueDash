import { useState } from 'react'
import { useStore } from '../mock/store'
import { fmtDate } from '../mock/data'
import Nav from '../components/Nav'

export default function Courses() {
  const { data, actions } = useStore()
  const [showAdd, setShowAdd] = useState(false)
  const [form, setForm] = useState({ course_name: '', course_number: '', semester: '', instructor_name: '' })
  const [error, setError] = useState(null)

  // US-12: group by semester; archived courses stay visible as history.
  const active = data.courses.filter((c) => !c.is_archived)
  const archived = data.courses.filter((c) => c.is_archived)
  const semesters = [...new Set(active.map((c) => c.semester))]

  const countFor = (id) =>
    data.assignments.filter((a) => a.course_id === id && !a.deleted_at).length

  const submit = async (e) => {
    e.preventDefault()
    if (!form.course_name.trim()) return setError('Course name is required.')
    try {
      await actions.addCourse({
        course_name: form.course_name.trim(),
        course_number: form.course_number.trim() || null,
        semester: form.semester.trim() || null,
        instructor_name: form.instructor_name.trim() || null,
      })
      setForm({ course_name: '', course_number: '', semester: '', instructor_name: '' })
      setShowAdd(false); setError(null)
    } catch (e2) { setError(e2.message) }
  }

  return (
    <main>
      <Nav />
      <h1>Courses</h1>
      <p className="muted">Organized by semester. Archiving keeps history — nothing is erased (US-12).</p>

      <div className="card">
        {showAdd ? (
          <form onSubmit={submit} className="row" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
            <input placeholder="Course name *" value={form.course_name}
              onChange={(e) => setForm({ ...form, course_name: e.target.value })} />
            <input placeholder="Number (e.g. BUS 210)" value={form.course_number}
              onChange={(e) => setForm({ ...form, course_number: e.target.value })} />
            <input placeholder="Semester (e.g. Fall 2026)" value={form.semester}
              onChange={(e) => setForm({ ...form, semester: e.target.value })} />
            <input placeholder="Instructor" value={form.instructor_name}
              onChange={(e) => setForm({ ...form, instructor_name: e.target.value })} />
            <button className="small primary" type="submit">Save course</button>
            <button className="small" type="button" onClick={() => setShowAdd(false)}>Cancel</button>
            {error && <div className="error">{error}</div>}
          </form>
        ) : (
          <button className="primary" onClick={() => setShowAdd(true)}>+ Add Course</button>
        )}
      </div>

      {semesters.map((sem) => (
        <div className="card" key={sem}>
          <h3>{sem}</h3>
          {active.filter((c) => c.semester === sem).map((c) => (
            <div className="row" key={c.course_id}>
              <span className="grow">
                <strong>{c.course_name}</strong>{' '}
                <span className="muted">{c.course_number}</span>
                {c.instructor_name && <div className="muted">{c.instructor_name}{c.office_hours ? ` · ${c.office_hours}` : ''}</div>}
              </span>
              <span className="muted">{countFor(c.course_id)} assignments</span>
              <button className="small" onClick={() => actions.archiveCourse(c.course_id)}>
                Archive
              </button>
            </div>
          ))}
        </div>
      ))}

      {archived.length > 0 && (
        <div className="card">
          <h3>Archived (history kept)</h3>
          {archived.map((c) => (
            <div className="row" key={c.course_id}>
              <span className="grow">
                <strong>{c.course_name}</strong>{' '}
                <span className="muted">{c.course_number} · {c.semester}</span>
              </span>
              <span className="muted">archived {fmtDate(c.archived_at)}</span>
            </div>
          ))}
        </div>
      )}
    </main>
  )
}
