import { useState } from 'react'
import { useStore } from '../mock/store'
import { fmtDateTime } from '../mock/data'
import Nav from '../components/Nav'

const KINDS = ['class', 'work', 'personal']
const RECUR = [
  ['', 'Does not repeat'],
  ['FREQ=WEEKLY;BYDAY=MO,WE', 'Weekly — Mon & Wed'],
  ['FREQ=WEEKLY;BYDAY=TU,TH', 'Weekly — Tue & Thu'],
  ['FREQ=WEEKLY;BYDAY=FR', 'Weekly — Friday'],
]

const toLocal = (iso) => {
  const d = new Date(iso)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

export default function Commitments() {
  const { data, actions } = useStore()
  const empty = { kind: 'work', title: '', starts_at: '', ends_at: '', recurrence_rule: '' }
  const [form, setForm] = useState(empty)
  const [editingId, setEditingId] = useState(null)
  const [occ, setOcc] = useState(null) // {commitment, date, mode, title, starts, ends}
  const [error, setError] = useState(null)

  const edit = (c) => {
    setEditingId(c.commitment_id)
    setForm({
      kind: c.kind, title: c.title,
      starts_at: toLocal(c.starts_at), ends_at: toLocal(c.ends_at),
      recurrence_rule: c.recurrence_rule ?? '',
    })
  }

  const submit = async (e) => {
    e.preventDefault()
    const start = new Date(form.starts_at)
    const end = new Date(form.ends_at)
    if (!form.title.trim()) return setError('Title is required.')
    if (!form.starts_at || !form.ends_at) return setError('Start and end times are required.')
    if (!(end > start)) return setError('End time must be after the start time.')
    try {
      const fields = {
        kind: form.kind, title: form.title.trim(),
        starts_at: start.toISOString(), ends_at: end.toISOString(),
        recurrence_rule: form.recurrence_rule || null,
      }
      if (editingId) await actions.updateCommitment(editingId, fields)
      else await actions.addCommitment(fields)
      setForm(empty); setEditingId(null); setError(null)
    } catch (e2) { setError(e2.message) }
  }

  // Spec p.16 (required): cancel or modify ONE occurrence; series untouched.
  const saveOccurrence = async () => {
    try {
      if (occ.mode === 'cancel') {
        await actions.occurrenceException(occ.commitment.commitment_id, {
          exception_date: occ.date, kind: 'cancelled',
        })
      } else {
        const s = new Date(`${occ.date}T${occ.starts}`), en = new Date(`${occ.date}T${occ.ends}`)
        if (!(en > s)) return setError('New end must be after new start.')
        await actions.occurrenceException(occ.commitment.commitment_id, {
          exception_date: occ.date, kind: 'modified',
          new_title: occ.title || null,
          new_starts_at: s.toISOString(), new_ends_at: en.toISOString(),
        })
      }
      setOcc(null); setError(null)
    } catch (e2) { setError(e2.message) }
  }

  const exceptionsFor = (c) => (c.commitment_exceptions ?? [])

  return (
    <main>
      <Nav />
      <h1>Commitments</h1>
      <p className="muted">Busy blocks only — DueDash never auto-books study sessions (US-05/US-15).</p>
      {error && <div className="error">{error}</div>}

      {KINDS.map((kind) => (
        <div className="card" key={kind}>
          <h3>{kind[0].toUpperCase() + kind.slice(1)}</h3>
          {data.commitments.filter((c) => c.kind === kind).map((c) => (
            <div key={c.commitment_id}>
              <div className="row">
                <span className="grow">{c.title}</span>
                <span className="muted">{fmtDateTime(c.starts_at)} → {fmtDateTime(c.ends_at)}</span>
                {c.recurrence_rule && <span className="badge">repeats</span>}
                <button className="small" onClick={() => edit(c)}>Edit</button>
                <button className="small" onClick={async () => {
                  if (window.confirm(`Delete "${c.title}"?`)) await actions.deleteCommitment(c.commitment_id)
                }}>Delete</button>
                {c.recurrence_rule && (
                  <button className="small" onClick={() =>
                    setOcc({ commitment: c, date: '', mode: 'cancel', title: c.title,
                      starts: toLocal(c.starts_at).slice(11), ends: toLocal(c.ends_at).slice(11) })
                  }>Edit this occurrence only</button>
                )}
              </div>
              {exceptionsFor(c).map((x) => (
                <div className="row muted" key={x.exception_id} style={{ paddingLeft: '1rem' }}>
                  ↳ {x.exception_date}: {x.kind === 'cancelled' ? 'cancelled' : `moved to ${fmtDateTime(x.new_starts_at)}`}
                </div>
              ))}
            </div>
          ))}
          {data.commitments.filter((c) => c.kind === kind).length === 0 && (
            <p className="muted">None recorded.</p>
          )}
        </div>
      ))}

      {occ && (
        <div className="card">
          <h3>Edit this occurrence only — {occ.commitment.title}</h3>
          <p className="muted">Other dates in the repeating series are not changed.</p>
          <div className="row">
            <input type="date" value={occ.date} onChange={(e) => setOcc({ ...occ, date: e.target.value })} />
            <select value={occ.mode} onChange={(e) => setOcc({ ...occ, mode: e.target.value })}>
              <option value="cancel">Cancel this occurrence</option>
              <option value="modify">Modify time/title</option>
            </select>
            {occ.mode === 'modify' && (
              <>
                <input value={occ.title} onChange={(e) => setOcc({ ...occ, title: e.target.value })} />
                <input type="time" value={occ.starts} onChange={(e) => setOcc({ ...occ, starts: e.target.value })} />
                <input type="time" value={occ.ends} onChange={(e) => setOcc({ ...occ, ends: e.target.value })} />
              </>
            )}
            <button className="small primary" disabled={!occ.date} onClick={saveOccurrence}>Save exception</button>
            <button className="small" onClick={() => setOcc(null)}>Cancel</button>
          </div>
        </div>
      )}

      <div className="card">
        <h3>{editingId ? 'Edit commitment' : 'Add a commitment'}</h3>
        <form onSubmit={submit}>
          <label><span>Kind</span>
            <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
              {KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
            </select>
          </label>
          <label><span>Title *</span>
            <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Bookstore shift" />
          </label>
          <label><span>Starts *</span>
            <input type="datetime-local" value={form.starts_at} onChange={(e) => setForm({ ...form, starts_at: e.target.value })} />
          </label>
          <label><span>Ends *</span>
            <input type="datetime-local" value={form.ends_at} onChange={(e) => setForm({ ...form, ends_at: e.target.value })} />
          </label>
          <label><span>Repeats</span>
            <select value={form.recurrence_rule} onChange={(e) => setForm({ ...form, recurrence_rule: e.target.value })}>
              {RECUR.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
            </select>
          </label>
          <button className="primary" type="submit">{editingId ? 'Save changes' : 'Save commitment'}</button>
          {editingId && (
            <button type="button" onClick={() => { setEditingId(null); setForm(empty) }}>Cancel</button>
          )}
        </form>
      </div>
    </main>
  )
}
