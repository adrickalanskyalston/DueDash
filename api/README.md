# DueDash API (Express + hosted Supabase)

Level 3. The browser calls **only** this API — it never talks to Supabase
directly. Runs locally on `127.0.0.1:3001` or on AWS Lambda + API Gateway
via `serverless.yml` (same Express app — see `src/lambda.js`).

## Authentication (Level 3, instructor-required)

- `POST /api/auth/login` {email, password} → `{access_token, refresh_token,
  expires_in, student}` — verified by Supabase Auth via the API.
- `POST /api/auth/refresh` {refresh_token} → new tokens (client auto-retries).
- `POST /api/auth/logout` (Bearer) → server-side revoke.
- Every other `/api/*` route requires `Authorization: Bearer <access_token>`
  → the API resolves the auth user to ONE Student (`students.auth_user_id`,
  fallback `students.email`) and scopes all queries to it. 401/403 otherwise.
- Two demo accounts are provisioned via `auth.admin.createUser` (service role)
  and linked to the seeded students by email/`auth_user_id`. Passwords are
  shared privately — never committed.

## Deploy to Lambda + API Gateway (one-time)

```bat
cd api
npm install -D serverless serverless-http
aws configure                          :: IAM creds with Lambda+API GW+IAM rights
set SUPABASE_URL=... & set SUPABASE_SERVICE_ROLE_KEY=... & set SUPABASE_ANON_KEY=...
npx serverless deploy --stage prod
```

Output `endpoint: https://<id>.execute-api.<region>.amazonaws.com` is the API
base URL. Put it in the Amplify branch env var `VITE_API_URL` and redeploy the
frontend; also set Amplify's SPA rewrite to `/index.html` for nested routes.

## Local setup (Windows)

```bat
cd api
copy .env.example .env
```

Edit `api/.env` and fill in values from your Supabase project
(Dashboard → Project Settings → API):

| Variable | Purpose |
|---|---|
| `PORT` | API port (default 3001) |
| `SUPABASE_URL` | Project URL, e.g. `https://<ref>.supabase.co` |
| `SUPABASE_ANON_KEY` | Kept from the template; used only if no service key |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-side key for data access |
| `ALLOWED_ORIGINS` | Comma-separated CORS origins (local dev + Amplify URL) |

Never commit `.env` — it is gitignored. Only `.env.example` is tracked.

## Database: script order

Run **in order** on a clean Supabase project (SQL Editor → New query → paste → Run):

1. `db/01_schema.sql` — 8 tables + checks + `assignment_display` view + ownership trigger
2. `db/02_seed.sql` — fictional rows (3 students, 4 courses, 5 assignments, …)
3. `db/03_rls.sql` — RLS + service-role permissions
4. `db/04_level3.sql` — **additive** Level 3 changes (auth_user_id,
   due_date_only, commitment_exceptions). Safe on the seeded project;
   never re-run `01_schema.sql` on it.

Verify with `db/README.md`'s row-count + rejection queries, then:

```bat
curl http://localhost:3001/api/db/health
:: expect {"status":"ok",...,"students":3}
```

## Run

```bat
cd api && npm install && npm run dev    :: API on http://127.0.0.1:3001
cd client && npm install && npm run dev :: UI on http://localhost:5173
```

Routes: see `api/openapi.yaml` — courses (+archive), assignments
(list/detail/create/patch/selective delete), subtasks (bulk from accepted
suggestions + toggle), weekly-plans (+manual create, plan-items add/edit/
remove), commitments, alerts (+generate-missed).

## Verify the live UI

Open http://localhost:5173 → Dashboard shows real seeded data.
**Write test:** `+ Add Assignment` → fill the shared form → submit → the new
assignment appears in Assignment List, its Detail page, and stays there after
a browser reload (proof it round-tripped through Express to Supabase).

## Security posture

Express binds to **127.0.0.1** locally; on Lambda it sits behind API Gateway.
The Supabase service-role key lives only in server env vars — never in the
browser bundle, repo, or logs. Every data route requires a Bearer token and
enforces student ownership (including nested references) server-side.

## Missed-plan alerts (prototype assumption)

`POST /api/alerts/generate-missed` scans planned items whose `planned_date`
is before "today" **in the student's `time_zone`** and creates a
`missed_plan` alert for incomplete targets. It runs on each client load —
there is no scheduler in this prototype. It is idempotent (one alert per
plan_item, ever), so reloads don't duplicate. Completed work never alerts.
Real delivery timing/channel stays open (see `docs/OPEN_QUESTIONS.md`).

## Smoke test

With the API running and the DB seeded:

```bat
:: Git Bash
BASE_URL=http://localhost:3001 bash tests/smoke.sh
```

Exercises 3+ GETs, a valid write (201), and invalid-input 4xxs; exits nonzero
on any failure. Needs no Supabase keys — it only calls Express.
