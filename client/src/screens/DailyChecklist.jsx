import { useState } from 'react'
import { useStore } from '../mock/store'
import { todayStr } from '../mock/data'
import Nav from '../components/Nav'

export default function DailyChecklist() {
  const { data, actions } = useStore()
  const [showDone, setShowDone] = useState(true)

  const today = todayStr()
  const currentPlan = data.weeklyPlans.find((w) => w.plan_state === 'current')
  const items = data.planItems
    .filter((p) => p.weekly_plan_id === currentPlan?.weekly_plan_id && p.planned_date === today)
    .sort((a, b) => a.sort_order - b.sort_order)

  const target = (p) =>
    p.subtask_id
      ? data.subtasks.find((s) => s.subtask_id === p.subtask_id)
      : data.assignments.find((a) => a.assignment_id === p.assignment_id)

  const pending = items.filter((p) => target(p)?.progress_state !== 'completed')
  const done = items.filter((p) => target(p)?.progress_state === 'completed')
  const total = items.reduce((n, p) => n + p.planned_minutes, 0)

  const row = (p, isDone) => {
    const t = target(p)
    return (
      <div className="row" key={p.plan_item_id}>
        <input
          type="checkbox" checked={isDone}
          onChange={() =>
            p.subtask_id ? actions.toggleSubtask(p.subtask_id) : actions.toggleAssignment(p.assignment_id)
          }
        />
        <span className="grow" style={isDone ? { textDecoration: 'line-through' } : undefined}>
          {t?.title ?? '(removed)'}
        </span>
        <span className="muted">{p.planned_minutes} min</span>
      </div>
    )
  }

  return (
    <main>
      <Nav />
      <h1>Daily Checklist</h1>
      <p className="muted">Today only · {pending.length} open · {done.length} done · ~{total} min planned</p>

      <div className="card">
        {pending.length === 0 && <p className="muted">Nothing left for today.</p>}
        {pending.map((p) => row(p, false))}
      </div>

      {done.length > 0 && (
        <div className="card">
          <h3>
            <button className="small" onClick={() => setShowDone((v) => !v)}>
              {showDone ? '▾' : '▸'}
            </button>{' '}
            Completed today ({done.length})
          </h3>
          {showDone && done.map((p) => row(p, true))}
        </div>
      )}
      <p className="muted">Check items off as you finish — progress updates everywhere.</p>
    </main>
  )
}
