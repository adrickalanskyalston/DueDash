import { useState } from 'react'
import { useStore } from '../mock/store'
import { fmtDateTime, todayStr } from '../mock/data'
import Nav from '../components/Nav'

const GROUPS = [
  ['due_soon', 'Upcoming deadlines'],
  ['overdue', 'Overdue work'],
  ['missed_plan', 'Missed planned tasks'],
]

export default function Reminders() {
  const { data, actions } = useStore()
  const [rescheduling, setRescheduling] = useState(null) // {alertId, planItemId, date}
  const [error, setError] = useState(null)

  const titleOf = (a) => data.assignments.find((x) => x.assignment_id === a.assignment_id)?.title ?? '(none)'

  const reschedule = async () => {
    if (!rescheduling?.date) return
    try {
      await actions.reschedulePlanItem(rescheduling.planItemId, rescheduling.date)
      setRescheduling(null); setError(null)
    } catch (e) { setError(e.message) }
  }

  return (
    <main>
      <Nav />
      <h1>Reminders</h1>
      <p className="muted">Approaching deadlines, overdue work, and missed planned tasks (US-11/US-18).</p>
      {error && <div className="error">{error}</div>}

      {GROUPS.map(([type, label]) => {
        const items = data.alerts.filter((a) => a.alert_type === type)
        return (
          <div className="card" key={type}>
            <h3>{label}</h3>
            {items.length === 0 && <p className="muted">None.</p>}
            {items.map((a) => (
              <div className="row" key={a.alert_id}>
                <span className="grow">{titleOf(a)}</span>
                <span className="muted">{fmtDateTime(a.created_at)}</span>
                <span className={`badge ${a.alert_state === 'unread' ? 'overdue' : 'completed'}`}>{a.alert_state}</span>
                {a.alert_type === 'missed_plan' && a.plan_item_id && a.alert_state === 'unread' && (
                  rescheduling?.alertId === a.alert_id ? (
                    <>
                      <input type="date" min={todayStr()} value={rescheduling.date}
                        onChange={(e) => setRescheduling({ ...rescheduling, date: e.target.value })} />
                      <button className="small primary" onClick={reschedule}>Save</button>
                      <button className="small" onClick={() => setRescheduling(null)}>Cancel</button>
                    </>
                  ) : (
                    <button className="small"
                      onClick={() => setRescheduling({ alertId: a.alert_id, planItemId: a.plan_item_id, date: todayStr() })}>
                      Reschedule
                    </button>
                  )
                )}
                {a.alert_state === 'unread' && (
                  <>
                    <button className="small" onClick={() => actions.resolveAlert(a.alert_id, 'read')}>Mark read</button>
                    <button className="small" onClick={() => actions.resolveAlert(a.alert_id, 'dismissed')}>Dismiss</button>
                  </>
                )}
              </div>
            ))}
          </div>
        )
      })}

      <div className="notice">
        <strong>Reminder settings</strong>
        <p className="muted">
          Delivery channel: <strong>TBD</strong> — in-app reminders only for this demo
          (email/push not confirmed). Timing and dismissal policy still open;
          missed-plan alerts are tracked separately from due-soon alerts (BR-11).
        </p>
      </div>
    </main>
  )
}
