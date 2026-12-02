import cors from 'cors'
import express from 'express'
import { createClient } from '@supabase/supabase-js'

// Load api/.env when present (ignored locally on Lambda — env is injected).
try {
  process.loadEnvFile()
} catch {
  /* .env is optional */
}

const app = express()
const PORT = process.env.PORT || 3001
// CORS: loopback dev + the deployed Amplify origin (no wildcard once deployed).
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS ||
  'http://localhost:5173,http://127.0.0.1:5173').split(',')

app.use(cors({
  origin: (origin, cb) => cb(null, !origin || ALLOWED_ORIGINS.includes(origin)),
}))
app.use(express.json())

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY } = process.env
const supabaseKey = SUPABASE_SERVICE_ROLE_KEY || SUPABASE_ANON_KEY
const supabase =
  SUPABASE_URL && supabaseKey ? createClient(SUPABASE_URL, supabaseKey) : null
// Anon client for end-user auth calls (sign-in / refresh). Never exposed to
// the browser — the API is the only Supabase caller.
const authClient =
  SUPABASE_URL && SUPABASE_ANON_KEY
    ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false } })
    : null

const requireDb = (req, res, next) => {
  if (!supabase) {
    return res.status(503).json({
      error: 'supabase_not_configured',
      detail: 'Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in api/.env',
    })
  }
  next()
}
const badReq = (res, msg) => res.status(400).json({ error: msg })
const upstream = (res, error) => res.status(502).json({ error: error.message })

// ---------------------------------------------------------------------------
// AUTH (BR-12/US-20, instructor-required): every /api/* data route requires a
// Supabase Auth Bearer token. The token's user maps to exactly ONE Student —
// by students.auth_user_id, falling back to students.email. The browser never
// supplies a student_id; req.sid is server-verified.
// ---------------------------------------------------------------------------
async function requireAuth(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '')
  if (!token) return res.status(401).json({ error: 'authentication required' })
  const { data, error } = await supabase.auth.getUser(token)
  if (error || !data?.user) {
    return res.status(401).json({ error: 'invalid or expired session' })
  }
  const { id: authId, email } = data.user
  let { data: student } = await supabase
    .from('students').select('*').eq('auth_user_id', authId).maybeSingle()
  if (!student && email) {
    const r = await supabase.from('students').select('*').eq('email', email).maybeSingle()
    student = r.data
  }
  if (!student) {
    return res.status(403).json({ error: 'no student record linked to this account' })
  }
  req.sid = student.student_id
  req.student = student
  req.accessToken = token
  next()
}
const noStudent = (res) =>
  res.status(502).json({ error: 'student_unavailable — is the schema seeded?' })

// ------------------------------------------------------------------ tz ----
// Date-only dues (AT-04): stored as 23:59:59 in the student's time zone.
function tzOffsetMinutes(date, tz) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hour12: false, year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  })
  const p = Object.fromEntries(dtf.formatToParts(date).map((x) => [x.type, x.value]))
  return (Date.UTC(+p.year, p.month - 1, +p.day, +p.hour === 24 ? 0 : +p.hour, +p.minute, +p.second) - date.getTime()) / 60000
}
function localToUtc(dateStr, timeStr, tz) {
  const guess = Date.parse(`${dateStr}T${timeStr}Z`)
  if (Number.isNaN(guess)) return null
  return new Date(guess - tzOffsetMinutes(new Date(guess), tz) * 60000)
}
const endOfDayUtc = (dateStr, tz) => localToUtc(dateStr, '23:59:59', tz ?? 'UTC')
const studentTz = (req) => req.student?.time_zone || 'UTC'

async function assignmentOwner(assignmentId) {
  const { data } = await supabase
    .from('assignments')
    .select('assignment_id, course_id, courses!inner(student_id)')
    .eq('assignment_id', assignmentId)
    .maybeSingle()
  return data ? { row: data, student_id: data.courses.student_id } : null
}
async function planItemOwner(planItemId) {
  const { data } = await supabase
    .from('plan_items')
    .select('plan_item_id, weekly_plans!inner(student_id)')
    .eq('plan_item_id', planItemId).maybeSingle()
  return data ? { row: data, student_id: data.weekly_plans.student_id } : null
}

// -------------------------------------------------- migration capability --
// db/04_level3.sql is additive; until it runs the API degrades gracefully —
// Prototype-2 features keep working, new features answer 503 migration_pending.
let migCap = null, migCapAt = 0
async function hasLevel3() {
  if (migCap === null || Date.now() - migCapAt > 30000) {
    const { error } = await supabase
      .from('commitment_exceptions').select('exception_id').limit(1)
    migCap = !error   // PGRST205 = table missing pre-migration
    migCapAt = Date.now()
  }
  return migCap
}
const pendingMigration = (res) =>
  res.status(503).json({ error: 'migration_pending — run db/04_level3.sql in the Supabase SQL Editor' })

const PROGRESS_STATES = ['not_started', 'in_progress', 'completed']

function validateAssignmentFields(body, { partial = false } = {}) {
  const errors = []
  if (!partial || 'title' in body) {
    if (typeof body.title !== 'string' || !body.title.trim()) errors.push('title is required')
  }
  if (!partial || 'due_at' in body) {
    if (body.due_date_only) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(body.due_at ?? '')) errors.push('due_at must be YYYY-MM-DD for date-only dues')
    } else if (!body.due_at || Number.isNaN(Date.parse(body.due_at))) {
      errors.push('due_at must be a valid date-time (or set due_date_only)')
    }
  }
  if (!partial || 'estimated_minutes' in body) {
    const m = Number(body.estimated_minutes)
    if (!Number.isFinite(m) || m < 0) errors.push('estimated_minutes must be a number >= 0')
  }
  if ('progress_state' in body && !PROGRESS_STATES.includes(body.progress_state)) {
    errors.push(`progress_state must be one of ${PROGRESS_STATES.join(', ')}`)
  }
  return errors
}

// ===================================================================== AUTH
app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'duedash-api' })
})

app.post('/api/auth/login', requireDb, async (req, res) => {
  if (!authClient) return res.status(503).json({ error: 'auth_not_configured' })
  const { email, password } = req.body ?? {}
  if (!email || !password) return badReq(res, 'email and password are required')
  const { data, error } = await authClient.auth.signInWithPassword({ email, password })
  if (error) return res.status(401).json({ error: 'invalid email or password' })
  const { user, session } = data
  let { data: student, error: linkErr } = await supabase
    .from('students').select('student_id, display_name, email, time_zone')
    .or(`auth_user_id.eq.${user.id},email.eq.${user.email}`).maybeSingle()
  if (linkErr) {
    // auth_user_id column not yet added (04_level3.sql pending) — email fallback
    const r = await supabase
      .from('students').select('student_id, display_name, email, time_zone')
      .eq('email', user.email).maybeSingle()
    student = r.data
  }
  if (!student) {
    return res.status(403).json({ error: 'account has no linked student record' })
  }
  res.json({
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    expires_in: session.expires_in,
    student,
  })
})

app.post('/api/auth/refresh', requireDb, async (req, res) => {
  if (!authClient) return res.status(503).json({ error: 'auth_not_configured' })
  const { refresh_token } = req.body ?? {}
  if (!refresh_token) return badReq(res, 'refresh_token is required')
  const { data, error } = await authClient.auth.refreshSession({ refresh_token })
  if (error || !data?.session) return res.status(401).json({ error: 'session refresh failed' })
  res.json({
    access_token: data.session.access_token,
    refresh_token: data.session.refresh_token,
    expires_in: data.session.expires_in,
  })
})

app.post('/api/auth/logout', requireDb, async (req, res) => {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '')
  if (token) await supabase.auth.admin.signOut(token).catch(() => null)
  res.json({ signed_out: true })
})

app.get('/api/db/health', requireDb, async (req, res) => {
  const { data, error } = await supabase.from('students').select('student_id')
  if (error) {
    return res.status(502).json({ status: 'schema_missing_or_unreachable', detail: error.message })
  }
  res.json({ status: 'ok', service: 'duedash-api', supabase: 'reachable', students: data.length })
})

app.get('/api/me', requireDb, requireAuth, async (req, res) => {
  res.json({
    student_id: req.sid,
    display_name: req.student.display_name,
    email: req.student.email,
    time_zone: req.student.time_zone,
  })
})

// ------------------------------------------------------------- courses ----
app.get('/api/courses', requireDb, requireAuth, async (req, res) => {
  let q = supabase
    .from('courses')
    .select('course_id, student_id, course_name, course_number, semester, instructor_name, instructor_email, office_hours, is_archived, archived_at')
    .eq('student_id', req.sid)
    .order('course_name')
  if (req.query.include_archived !== 'true') q = q.eq('is_archived', false)
  const { data, error } = await q
  if (error) return upstream(res, error)
  res.json(data)
})

app.post('/api/courses', requireDb, requireAuth, async (req, res) => {
  const { course_name, course_number, semester, instructor_name, instructor_email, office_hours } = req.body ?? {}
  if (!course_name?.trim()) return badReq(res, 'course_name is required')
  if (!course_number?.trim()) return badReq(res, 'course_number is required')
  const { data, error } = await supabase
    .from('courses')
    .insert({
      student_id: req.sid,
      course_name: course_name.trim(),
      course_number: course_number?.trim() || null,
      semester: semester?.trim() || null,
      instructor_name: instructor_name?.trim() || null,
      instructor_email: instructor_email?.trim() || null,
      office_hours: office_hours?.trim() || null,
    })
    .select().single()
  if (error) return upstream(res, error)
  res.status(201).json(data)
})

app.post('/api/courses/:id/archive', requireDb, requireAuth, async (req, res) => {
  const { data: course } = await supabase
    .from('courses').select('course_id').eq('course_id', req.params.id).eq('student_id', req.sid).maybeSingle()
  if (!course) return res.status(404).json({ error: 'course not found for this student' })
  const { data, error } = await supabase
    .from('courses')
    .update({ is_archived: true, archived_at: new Date().toISOString() })
    .eq('course_id', req.params.id)
    .select().single()
  if (error) return upstream(res, error)
  res.json(data)
})

// ---------------------------------------------------------- assignments ----
app.get('/api/assignments', requireDb, requireAuth, async (req, res) => {
  const { data, error } = await supabase
    .from('assignment_display').select('*').eq('student_id', req.sid).order('due_at')
  if (error) return upstream(res, error)
  res.json(data)
})

app.get('/api/assignments/:id', requireDb, requireAuth, async (req, res) => {
  const owned = await assignmentOwner(req.params.id)
  if (!owned || owned.student_id !== req.sid) {
    return res.status(404).json({ error: 'assignment not found for this student' })
  }
  const { data: assignment, error } = await supabase
    .from('assignment_display').select('*').eq('assignment_id', req.params.id).single()
  if (error) return res.status(404).json({ error: 'assignment not found (or soft-deleted)' })
  const { data: subtasks, error: sErr } = await supabase
    .from('subtasks').select('*')
    .eq('assignment_id', req.params.id).is('deleted_at', null).order('sort_order')
  if (sErr) return upstream(res, sErr)
  res.json({ ...assignment, subtasks })
})

app.post('/api/assignments', requireDb, requireAuth, async (req, res) => {
  const errors = validateAssignmentFields(req.body)
  if (!req.body.course_id) errors.push('course_id is required (BR-01: every assignment needs a course)')
  if (errors.length) return badReq(res, errors.join('; '))
  const { data: course } = await supabase
    .from('courses').select('course_id').eq('course_id', req.body.course_id).eq('student_id', req.sid).maybeSingle()
  if (!course) return res.status(403).json({ error: 'course_id does not belong to this student' })

  const dateOnly = Boolean(req.body.due_date_only)
  if (dateOnly && !(await hasLevel3())) return pendingMigration(res)
  const dueAt = dateOnly
    ? endOfDayUtc(req.body.due_at, studentTz(req))
    : new Date(req.body.due_at)
  if (!dueAt) return badReq(res, 'due_at is not a valid date')

  const { data, error } = await supabase
    .from('assignments')
    .insert({
      course_id: req.body.course_id,
      title: req.body.title.trim(),
      due_at: dueAt.toISOString(),
      ...(await hasLevel3() ? { due_date_only: dateOnly } : {}),
      estimated_minutes: Number(req.body.estimated_minutes),
      estimate_note: req.body.estimate_note?.trim() || null,
      progress_state: 'not_started',
    })
    .select().single()
  if (error) return upstream(res, error)
  res.status(201).json(data)
})

app.patch('/api/assignments/:id', requireDb, requireAuth, async (req, res) => {
  const owned = await assignmentOwner(req.params.id)
  if (!owned || owned.student_id !== req.sid) {
    return res.status(404).json({ error: 'assignment not found for this student' })
  }
  const errors = validateAssignmentFields(req.body, { partial: true })
  if (errors.length) return badReq(res, errors.join('; '))

  const level3 = await hasLevel3()
  if ('due_date_only' in req.body && !level3) return pendingMigration(res)
  const allowed = ['title', 'estimated_minutes', 'estimate_note', 'progress_state', 'due_date_only']
  const patch = {}
  for (const k of allowed) if (k in req.body) patch[k] = req.body[k]
  if ('due_at' in req.body) {
    const dateOnly = Boolean(req.body.due_date_only)
    patch.due_at = (dateOnly
      ? endOfDayUtc(req.body.due_at, studentTz(req))
      : new Date(req.body.due_at))?.toISOString()
    if (!patch.due_at) return badReq(res, 'due_at is not a valid date')
  }
  if ('estimated_minutes' in patch) patch.estimated_minutes = Number(patch.estimated_minutes)
  if ('progress_state' in patch) {
    patch.completed_at = patch.progress_state === 'completed' ? new Date().toISOString() : null
  }
  if (Object.keys(patch).length === 0) return badReq(res, 'no updatable fields supplied')

  const { data, error } = await supabase
    .from('assignments').update(patch).eq('assignment_id', req.params.id).select().single()
  if (error) return upstream(res, error)
  res.json(data)
})

// Selective soft deletion (BR-09/US-16): ?mode=remove also clears linked
// subtasks + plan items; ?mode=keep preserves them as history.
app.delete('/api/assignments/:id', requireDb, requireAuth, async (req, res) => {
  const mode = req.query.mode || 'keep'
  if (!['keep', 'remove'].includes(mode)) {
    return badReq(res, "mode must be 'keep' or 'remove'")
  }
  const owned = await assignmentOwner(req.params.id)
  if (!owned || owned.student_id !== req.sid) {
    return res.status(404).json({ error: 'assignment not found for this student' })
  }
  const now = new Date().toISOString()
  const { error } = await supabase
    .from('assignments').update({ deleted_at: now }).eq('assignment_id', req.params.id)
  if (error) return upstream(res, error)
  if (mode === 'remove') {
    const { data: subs } = await supabase
      .from('subtasks').select('subtask_id').eq('assignment_id', req.params.id)
    const subIds = (subs ?? []).map((s) => s.subtask_id)
    await supabase.from('subtasks').update({ deleted_at: now }).eq('assignment_id', req.params.id)
    await supabase.from('plan_items').delete().eq('assignment_id', req.params.id)
    if (subIds.length) await supabase.from('plan_items').delete().in('subtask_id', subIds)
  }
  res.json({ deleted: req.params.id, mode, soft_deleted_at: now })
})

// -------------------------------------------------------------- subtasks ---
app.get('/api/subtasks', requireDb, requireAuth, async (req, res) => {
  const { data, error } = await supabase
    .from('subtasks')
    .select('*, assignments!inner(courses!inner(student_id))')
    .eq('assignments.courses.student_id', req.sid)
    .is('deleted_at', null)
    .order('sort_order')
  if (error) return upstream(res, error)
  res.json(data.map(({ assignments, ...rest }) => rest))
})

app.patch('/api/subtasks/:id', requireDb, requireAuth, async (req, res) => {
  const { data: sub } = await supabase
    .from('subtasks')
    .select('subtask_id, assignments!inner(courses!inner(student_id))')
    .eq('subtask_id', req.params.id).maybeSingle()
  if (!sub || sub.assignments.courses.student_id !== req.sid) {
    return res.status(404).json({ error: 'subtask not found for this student' })
  }
  if (!PROGRESS_STATES.includes(req.body.progress_state)) {
    return badReq(res, `progress_state must be one of ${PROGRESS_STATES.join(', ')}`)
  }
  // BR-06/US-09: subtask completion NEVER cascades to the parent — only an
  // explicit PATCH on the assignment completes it.
  const { data, error } = await supabase
    .from('subtasks')
    .update({
      progress_state: req.body.progress_state,
      completed_at: req.body.progress_state === 'completed' ? new Date().toISOString() : null,
    })
    .eq('subtask_id', req.params.id).select().single()
  if (error) return upstream(res, error)
  res.json(data)
})

// Accepted suggestion steps → real subtask rows (US-04).
app.post('/api/subtasks', requireDb, requireAuth, async (req, res) => {
  const { assignment_id, steps } = req.body ?? {}
  if (!assignment_id || !Array.isArray(steps) || steps.length === 0) {
    return badReq(res, 'assignment_id and a non-empty steps[] array are required')
  }
  const owned = await assignmentOwner(assignment_id)
  if (!owned || owned.student_id !== req.sid) {
    return res.status(403).json({ error: 'assignment_id does not belong to this student' })
  }
  for (const [i, s] of steps.entries()) {
    if (!s.title?.trim()) return badReq(res, `steps[${i}].title is required`)
    if (s.estimated_minutes != null && (!Number.isFinite(Number(s.estimated_minutes)) || Number(s.estimated_minutes) < 0)) {
      return badReq(res, `steps[${i}].estimated_minutes must be >= 0`)
    }
    if (s.due_at != null && Number.isNaN(Date.parse(s.due_at))) {
      return badReq(res, `steps[${i}].due_at must be a valid date-time`)
    }
  }
  const { data: existing } = await supabase
    .from('subtasks').select('sort_order').eq('assignment_id', assignment_id).order('sort_order', { ascending: false }).limit(1)
  const base = existing?.[0]?.sort_order ?? 0
  const rows = steps.map((s, i) => ({
    assignment_id,
    title: s.title.trim(),
    due_at: s.due_at ? new Date(s.due_at).toISOString() : null,
    estimated_minutes: s.estimated_minutes == null ? null : Number(s.estimated_minutes),
    sort_order: base + i + 1,
  }))
  const { data, error } = await supabase.from('subtasks').insert(rows).select()
  if (error) return upstream(res, error)
  res.status(201).json(data)
})

// ---------------------------------------------------------- weekly plans ---
app.get('/api/weekly-plans', requireDb, requireAuth, async (req, res) => {
  const { data, error } = await supabase
    .from('weekly_plans')
    .select('*, plan_items(*)')
    .eq('student_id', req.sid)
    .order('week_start', { ascending: false })
  if (error) return upstream(res, error)
  res.json(data)
})

app.post('/api/weekly-plans', requireDb, requireAuth, async (req, res) => {
  const { week_start } = req.body ?? {}
  if (!week_start || !/^\d{4}-\d{2}-\d{2}$/.test(week_start)) {
    return badReq(res, 'week_start is required as YYYY-MM-DD')
  }
  await supabase.from('weekly_plans')
    .update({ plan_state: 'archived', archived_at: new Date().toISOString() })
    .eq('student_id', req.sid).eq('plan_state', 'current')
  const { data, error } = await supabase
    .from('weekly_plans')
    .insert({ student_id: req.sid, week_start, plan_state: 'current' })
    .select().single()
  if (error) return upstream(res, error)
  res.status(201).json(data)
})

app.post('/api/plan-items', requireDb, requireAuth, async (req, res) => {
  const { weekly_plan_id, assignment_id, subtask_id, planned_date, planned_minutes } = req.body ?? {}
  if (!weekly_plan_id) return badReq(res, 'weekly_plan_id is required')
  if (Boolean(assignment_id) === Boolean(subtask_id)) {
    return badReq(res, 'exactly one of assignment_id or subtask_id is required (BR-08)')
  }
  if (!planned_date || Number.isNaN(Date.parse(planned_date))) return badReq(res, 'planned_date must be a valid date')
  if (!Number.isFinite(Number(planned_minutes)) || Number(planned_minutes) < 0) {
    return badReq(res, 'planned_minutes must be a number >= 0')
  }
  const { data: plan } = await supabase
    .from('weekly_plans').select('weekly_plan_id').eq('weekly_plan_id', weekly_plan_id).eq('student_id', req.sid).maybeSingle()
  if (!plan) return res.status(403).json({ error: 'weekly_plan_id does not belong to this student' })
  if (assignment_id) {
    const owned = await assignmentOwner(assignment_id)
    if (!owned || owned.student_id !== req.sid) {
      return res.status(403).json({ error: 'assignment_id does not belong to this student' })
    }
  } else {
    const { data: sub } = await supabase
      .from('subtasks').select('subtask_id, assignments!inner(courses!inner(student_id))')
      .eq('subtask_id', subtask_id).maybeSingle()
    if (!sub || sub.assignments.courses.student_id !== req.sid) {
      return res.status(403).json({ error: 'subtask_id does not belong to this student' })
    }
  }
  const { data, error } = await supabase
    .from('plan_items')
    .insert({ weekly_plan_id, assignment_id: assignment_id ?? null, subtask_id: subtask_id ?? null,
      planned_date, planned_minutes: Number(planned_minutes) })
    .select().single()
  if (error) return upstream(res, error)
  res.status(201).json(data)
})

app.patch('/api/plan-items/:id', requireDb, requireAuth, async (req, res) => {
  const patch = {}
  if ('planned_date' in req.body) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(req.body.planned_date)) {
      return badReq(res, 'planned_date must be YYYY-MM-DD')
    }
    patch.planned_date = req.body.planned_date
  }
  if ('planned_minutes' in req.body) {
    if (!Number.isFinite(Number(req.body.planned_minutes)) || Number(req.body.planned_minutes) < 0) {
      return badReq(res, 'planned_minutes must be a number >= 0')
    }
    patch.planned_minutes = Number(req.body.planned_minutes)
  }
  if (Object.keys(patch).length === 0) return badReq(res, 'no updatable fields supplied')
  const owned = await planItemOwner(req.params.id)
  if (!owned || owned.student_id !== req.sid) {
    return res.status(404).json({ error: 'plan item not found for this student' })
  }
  const { data, error } = await supabase
    .from('plan_items').update(patch).eq('plan_item_id', req.params.id).select().single()
  if (error) return upstream(res, error)
  res.json(data)
})

app.delete('/api/plan-items/:id', requireDb, requireAuth, async (req, res) => {
  const owned = await planItemOwner(req.params.id)
  if (!owned || owned.student_id !== req.sid) {
    return res.status(404).json({ error: 'plan item not found for this student' })
  }
  const { error } = await supabase
    .from('plan_items').delete().eq('plan_item_id', req.params.id)
  if (error) return upstream(res, error)
  res.json({ deleted: req.params.id })
})

// ------------------------------------------------------------ commitments --
app.get('/api/commitments', requireDb, requireAuth, async (req, res) => {
  const withExceptions = await hasLevel3()
  const { data, error } = await supabase
    .from('commitments')
    .select(withExceptions ? '*, commitment_exceptions(*)' : '*')
    .eq('student_id', req.sid).order('starts_at')
  if (error) return upstream(res, error)
  res.json(data)
})

app.post('/api/commitments', requireDb, requireAuth, async (req, res) => {
  const { kind, title, starts_at, ends_at, recurrence_rule } = req.body ?? {}
  if (!['class', 'work', 'personal'].includes(kind)) return badReq(res, "kind must be class, work, or personal")
  if (!title?.trim()) return badReq(res, 'title is required')
  if (Number.isNaN(Date.parse(starts_at)) || Number.isNaN(Date.parse(ends_at))) {
    return badReq(res, 'starts_at and ends_at must be valid date-times')
  }
  if (!(new Date(ends_at) > new Date(starts_at))) return badReq(res, 'ends_at must be after starts_at')
  const { data, error } = await supabase
    .from('commitments')
    .insert({ student_id: req.sid, kind, title: title.trim(),
      starts_at: new Date(starts_at).toISOString(), ends_at: new Date(ends_at).toISOString(),
      recurrence_rule: recurrence_rule || null })
    .select().single()
  if (error) return upstream(res, error)
  res.status(201).json(data)
})

app.patch('/api/commitments/:id', requireDb, requireAuth, async (req, res) => {
  const { data: c } = await supabase
    .from('commitments').select('commitment_id').eq('commitment_id', req.params.id).eq('student_id', req.sid).maybeSingle()
  if (!c) return res.status(404).json({ error: 'commitment not found for this student' })
  const allowed = ['kind', 'title', 'starts_at', 'ends_at', 'recurrence_rule']
  const patch = {}
  for (const k of allowed) if (k in req.body) patch[k] = req.body[k]
  if ('kind' in patch && !['class', 'work', 'personal'].includes(patch.kind)) {
    return badReq(res, "kind must be class, work, or personal")
  }
  if ('starts_at' in patch || 'ends_at' in patch) {
    const s = new Date(patch.starts_at ?? c.starts_at), e = new Date(patch.ends_at ?? c.ends_at)
    if (Number.isNaN(s) || Number.isNaN(e) || !(e > s)) return badReq(res, 'ends_at must be after starts_at')
    if ('starts_at' in patch) patch.starts_at = s.toISOString()
    if ('ends_at' in patch) patch.ends_at = e.toISOString()
  }
  if (Object.keys(patch).length === 0) return badReq(res, 'no updatable fields supplied')
  const { data, error } = await supabase
    .from('commitments').update(patch).eq('commitment_id', req.params.id).select().single()
  if (error) return upstream(res, error)
  res.json(data)
})

app.delete('/api/commitments/:id', requireDb, requireAuth, async (req, res) => {
  const { data: c } = await supabase
    .from('commitments').select('commitment_id').eq('commitment_id', req.params.id).eq('student_id', req.sid).maybeSingle()
  if (!c) return res.status(404).json({ error: 'commitment not found for this student' })
  const { error } = await supabase
    .from('commitments').delete().eq('commitment_id', req.params.id)
  if (error) return upstream(res, error)
  res.json({ deleted: req.params.id })
})

// "Edit this occurrence only" (spec p.16, required): record an exception for
// ONE date of a recurring series — 'cancelled' removes that occurrence,
// 'modified' overrides title/times. Other occurrences are untouched.
app.post('/api/commitments/:id/occurrence', requireDb, requireAuth, async (req, res) => {
  if (!(await hasLevel3())) return pendingMigration(res)
  const { data: c } = await supabase
    .from('commitments').select('commitment_id').eq('commitment_id', req.params.id).eq('student_id', req.sid).maybeSingle()
  if (!c) return res.status(404).json({ error: 'commitment not found for this student' })
  const { exception_date, kind, new_title, new_starts_at, new_ends_at } = req.body ?? {}
  if (!/^\d{4}-\d{2}-\d{2}$/.test(exception_date ?? '')) {
    return badReq(res, 'exception_date is required as YYYY-MM-DD')
  }
  if (!['cancelled', 'modified'].includes(kind)) {
    return badReq(res, "kind must be 'cancelled' or 'modified'")
  }
  if (kind === 'modified') {
    if (Number.isNaN(Date.parse(new_starts_at)) || Number.isNaN(Date.parse(new_ends_at))) {
      return badReq(res, 'modified occurrences need new_starts_at and new_ends_at')
    }
    if (!(new Date(new_ends_at) > new Date(new_starts_at))) {
      return badReq(res, 'new_ends_at must be after new_starts_at')
    }
  }
  const row = {
    commitment_id: req.params.id, exception_date, kind,
    new_title: new_title?.trim() || null,
    new_starts_at: kind === 'modified' ? new Date(new_starts_at).toISOString() : null,
    new_ends_at: kind === 'modified' ? new Date(new_ends_at).toISOString() : null,
  }
  const { data, error } = await supabase
    .from('commitment_exceptions')
    .upsert(row, { onConflict: 'commitment_id,exception_date' })
    .select().single()
  if (error) return upstream(res, error)
  res.status(201).json(data)
})

// Remove a previously recorded occurrence exception (undo).
app.delete('/api/commitments/:id/occurrence', requireDb, requireAuth, async (req, res) => {
  if (!(await hasLevel3())) return pendingMigration(res)
  const { data: c } = await supabase
    .from('commitments').select('commitment_id').eq('commitment_id', req.params.id).eq('student_id', req.sid).maybeSingle()
  if (!c) return res.status(404).json({ error: 'commitment not found for this student' })
  const { exception_date } = req.body ?? {}
  if (!/^\d{4}-\d{2}-\d{2}$/.test(exception_date ?? '')) {
    return badReq(res, 'exception_date is required as YYYY-MM-DD')
  }
  const { error } = await supabase
    .from('commitment_exceptions').delete()
    .eq('commitment_id', req.params.id).eq('exception_date', exception_date)
  if (error) return upstream(res, error)
  res.json({ restored: exception_date })
})

// ----------------------------------------------------------------- alerts --
app.get('/api/alerts', requireDb, requireAuth, async (req, res) => {
  const { data, error } = await supabase
    .from('alerts').select('*').eq('student_id', req.sid).order('created_at', { ascending: false })
  if (error) return upstream(res, error)
  res.json(data)
})

// Missed-plan alerts (US-19): past-due incomplete planned work, evaluated in
// the student's time zone. Idempotent via the unique index; completed work
// never alerts. PROTOTYPE ASSUMPTION: runs on client load, not a scheduler.
app.post('/api/alerts/generate-missed', requireDb, requireAuth, async (req, res) => {
  const tz = studentTz(req)
  const today = new Date().toLocaleDateString('en-CA', { timeZone: tz })

  const { data: items, error } = await supabase
    .from('plan_items')
    .select('plan_item_id, weekly_plan_id, assignment_id, subtask_id, planned_date, weekly_plans!inner(student_id)')
    .eq('weekly_plans.student_id', req.sid)
    .lt('planned_date', today)
  if (error) return upstream(res, error)

  const { data: existing } = await supabase
    .from('alerts').select('plan_item_id').eq('student_id', req.sid).eq('alert_type', 'missed_plan')
  const alerted = new Set((existing ?? []).map((a) => a.plan_item_id))

  let created = 0
  for (const it of items ?? []) {
    if (alerted.has(it.plan_item_id)) continue
    const table = it.assignment_id ? 'assignments' : 'subtasks'
    const col = it.assignment_id ? 'assignment_id' : 'subtask_id'
    const { data: target } = await supabase
      .from(table).select('progress_state, assignment_id').eq(col, it.assignment_id ?? it.subtask_id).maybeSingle()
    if (!target || target.progress_state === 'completed') continue
    const { error: insErr } = await supabase.from('alerts').insert({
      student_id: req.sid,
      plan_item_id: it.plan_item_id,
      assignment_id: it.assignment_id ?? target.assignment_id ?? null,
      alert_type: 'missed_plan',
    })
    if (insErr && insErr.code !== '23505') return upstream(res, insErr)
    if (!insErr) created++
  }
  res.json({ checked: items?.length ?? 0, created, student_time_zone: tz, student_today: today })
})

app.patch('/api/alerts/:id', requireDb, requireAuth, async (req, res) => {
  const { data: alert } = await supabase
    .from('alerts').select('alert_id').eq('alert_id', req.params.id).eq('student_id', req.sid).maybeSingle()
  if (!alert) return res.status(404).json({ error: 'alert not found for this student' })
  if (!['read', 'dismissed', 'unread'].includes(req.body.alert_state)) {
    return badReq(res, 'alert_state must be read, dismissed, or unread')
  }
  const { data, error } = await supabase
    .from('alerts')
    .update({ alert_state: req.body.alert_state,
      read_at: req.body.alert_state === 'unread' ? null : new Date().toISOString() })
    .eq('alert_id', req.params.id).select().single()
  if (error) return upstream(res, error)
  res.json(data)
})

// Reschedule a missed planned item (AT-06/US-18): moves the plan item to a
// new date and marks its alert read — audit history preserved.
app.post('/api/plan-items/:id/reschedule', requireDb, requireAuth, async (req, res) => {
  const { new_date } = req.body ?? {}
  if (!/^\d{4}-\d{2}-\d{2}$/.test(new_date ?? '')) {
    return badReq(res, 'new_date is required as YYYY-MM-DD')
  }
  const owned = await planItemOwner(req.params.id)
  if (!owned || owned.student_id !== req.sid) {
    return res.status(404).json({ error: 'plan item not found for this student' })
  }
  const { data, error } = await supabase
    .from('plan_items').update({ planned_date: new_date }).eq('plan_item_id', req.params.id).select().single()
  if (error) return upstream(res, error)
  await supabase.from('alerts')
    .update({ alert_state: 'read', read_at: new Date().toISOString() })
    .eq('plan_item_id', req.params.id).eq('alert_type', 'missed_plan')
  res.json(data)
})

// JSON error handler — unexpected upstream/async failures as 502, never HTML.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => upstream(res, err))

// Exported for the Lambda handler; app.listen only runs as a local server.
export default app

if (!process.env.AWS_LAMBDA_FUNCTION_NAME) {
  app.listen(PORT, '127.0.0.1', () => {
    console.log(`DueDash API listening on http://127.0.0.1:${PORT}`)
    console.log(
      supabase
        ? `Supabase: configured (${SUPABASE_SERVICE_ROLE_KEY ? 'service role' : 'anon'} key)`
        : 'Supabase: NOT configured (api/.env missing)',
    )
  })
}
