# DueDash

A student planning app that helps college students **catch up on overdue
coursework** — catching up is the primary goal; preventing future late work is
secondary. Complements Canvas and Google Calendar; it never submits or
completes academic work for the student.

**Live frontend:** https://duedash.amplify.app (AWS Amplify)
**Live API:** https://dyzvj0l16d.execute-api.us-east-2.amazonaws.com (API Gateway + Lambda, us-east-2)

## Architecture

```
Browser (React, Amplify) ──HTTPS──▶ Express API (Lambda/API Gateway or local)
                                        │
                                        ▼
                                  Supabase Postgres
                                  (service-role key, server-side only)
```

The browser calls **only** the API — never Supabase directly. Sign-in is real:
Supabase Auth email/password verified by the API, which maps each auth user to
exactly one Student and scopes every query to that student (BR-12/US-20).

## Features (Level 3)

- **Login** (required): email/password via Supabase Auth; invalid-credentials
  error, session persistence across refresh, visible Sign out.
- **Dashboard**: today's work, overdue emphasis, catch-up progress, important
  missed-work reminders.
- **Assignments** grouped by course (overdue prominent in-group); shared
  Add/Edit form with required title + due **date** and optional exact time.
- **Courses** with Add Course control and a separate Archived section.
- **Weekly Plan** with List/Calendar toggle, per-day busy blocks (including
  recurring commitments), manual add/edit/remove — no auto-booked study time.
- **Daily Checklist** with a collapsible Completed section.
- **Commitments** add/edit/delete plus "Edit this occurrence only" — cancel or
  modify a single date of a recurring series without touching the rest.
- **Reminders** for upcoming/overdue/missed work; missed items offer a
  Reschedule action. Delivery channel remains TBD (in-app only).
- **Subtask Suggestions** by assignment type (paper/exam/presentation/general),
  editable before accept/decline. Completing every subtask never auto-completes
  the parent — only the student's explicit action does (AT-08).

## Repository layout

```
client/               React + Vite frontend (JavaScript)
api/                  Express API + openapi.yaml + serverless.yml (Lambda)
tests/                smoke.sh — authenticated cURL smoke test
db/                   SQL: 01_schema → 02_seed → 03_rls → 04_level3 (additive)
docs/                 PRD, task list, workspace rules, open questions
```

## Local setup (Windows)

Prerequisites: Node.js 18+, Git, and a hosted Supabase project.

```bat
cd client && npm install
cd ..\api && npm install
copy .env.example .env      :: fill SUPABASE_URL + keys
```

Database scripts — run **in order** in the Supabase SQL Editor on a **clean**
project (`01_schema.sql` drops tables — never run it on a project with data):

1. `db/01_schema.sql` — tables, checks, triggers, derived-Overdue view
2. `db/02_seed.sql` — fictional seed data
3. `db/03_rls.sql` — RLS + service-role permissions
4. `db/04_level3.sql` — additive: auth mapping, date-only dues, exceptions
5. `db/05_view_due_date_only.sql` — expose `due_date_only` via the view

Run both halves locally:

```bat
cd api && npm run dev       :: API on http://127.0.0.1:3001
cd client && npm run dev    :: UI on http://localhost:5173
```

## Demo access

Sign in at https://duedash.amplify.app with a preconfigured fictional student
account (e.g. `jordan.lee@example.edu`). Two demo accounts exist for isolation
testing (Jordan Lee / Maya Rodriguez). **Demo passwords are shared privately
with the instructor — they are not in this repository.** Public signup is not
part of the demo. Locally, the same accounts work against
`http://127.0.0.1:3001` once `api/.env` is configured.

## Deployment

- **Frontend:** AWS Amplify, auto-builds on push to `feature/prototype-2`.
  The app uses **hash routing** (`/#/assignments`), so deep links and
  refreshes work on the plain static host with no SPA-rewrite rule needed.
  Build env var `VITE_API_URL` points the bundle at the API.
- **API:** `api/serverless.yml` deploys the same Express app to Lambda +
  HTTP API via Serverless Framework (runtime `nodejs22.x`). Env vars
  (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY`,
  `ALLOWED_ORIGINS`) are injected at deploy — never committed.
  Details + CloudShell runbook: [api/README.md](api/README.md).

## Verification

```bat
:: local
cd client && npm run build && npm run lint
cd api && npm start

:: smoke test (works local or deployed; needs demo credentials)
BASE_URL=http://localhost:3001 SMOKE_EMAIL=... SMOKE_PASSWORD=... bash tests/smoke.sh
```

Endpoint reference: [api/openapi.yaml](api/openapi.yaml).

## Known limitations / prototype assumptions

- **Timezone:** date-only dues are stored as 23:59:59 in the student's
  `time_zone`; display never fabricates an hour (documented AT-04 decision).
- **Missed alerts** are generated on client load, not by a scheduler — the
  student-time-zone "day passed" check is a documented prototype assumption.
- **Reminder delivery** is in-app only; channel/timing undecided.
- **Progress %, overcapacity warnings** remain open design decisions.
- **No public signup/recovery** — accounts are provisioned by an admin.
- Service-role key bypasses RLS by design for the demo; per-user RLS policies
  are a post-demo hardening step.
- **Hash URLs:** bare `/assignments`-style deep links (no `#`) 404 on the
  static host — use the hash form the app generates (`/#/assignments`).
