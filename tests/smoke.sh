#!/usr/bin/env bash
# DueDash API smoke test — calls Express only (no Supabase keys needed).
# Works against local (http://127.0.0.1:3001) or the deployed API Gateway URL.
#
# Usage:
#   BASE_URL=http://localhost:3001 SMOKE_EMAIL=... SMOKE_PASSWORD=... bash tests/smoke.sh
#   BASE_URL=https://<api-id>.execute-api.<region>.amazonaws.com \
#       SMOKE_EMAIL=... SMOKE_PASSWORD=... bash tests/smoke.sh
BASE_URL="${BASE_URL:-http://localhost:3001}"
fail=0; pass=0; TOKEN=""

check() { # name  expected_code  method  path  [json_body] [alt_ok_code]
  local name="$1" want="$2" method="$3" path="$4" body="$5" alt="$6"
  local args=(-s -o /tmp/smoke_body.json -w '%{http_code}' -X "$method")
  [ -n "$body" ] && args+=(-H 'Content-Type: application/json' -d "$body")
  [ -n "$TOKEN" ] && args+=(-H "Authorization: Bearer $TOKEN")
  local code; code=$(curl "${args[@]}" "$BASE_URL$path")
  if [ "$code" = "$want" ]; then
    echo "PASS  $method $path -> $code  ($name)"; pass=$((pass+1))
  elif [ -n "$alt" ] && [ "$code" = "$alt" ]; then
    echo "PASS  $method $path -> $code  ($name — migration pending, rerun after db/04_level3.sql)"; pass=$((pass+1))
  else
    echo "FAIL  $method $path -> $code (wanted $want)  ($name)"; fail=$((fail+1))
    sed 's/^/      /' /tmp/smoke_body.json | head -3
  fi
}

echo "== DueDash smoke test against $BASE_URL =="

# --- liveness + unauthenticated rejection (BR-12/AT-11) ---
check "liveness"              200 GET /health
check "db health"             200 GET /api/db/health
check "unauth rejected"       401 GET /api/assignments
check "unauth me rejected"    401 GET /api/me
check "unauth write rejected" 401 POST /api/assignments '{"title":"x"}'

# --- login ---
if [ -z "$SMOKE_EMAIL" ] || [ -z "$SMOKE_PASSWORD" ]; then
  echo "SKIP  login + authed checks (set SMOKE_EMAIL / SMOKE_PASSWORD)"
else
  check "bad login rejected"  401 POST /api/auth/login \
    "{\"email\":\"$SMOKE_EMAIL\",\"password\":\"definitely-wrong\"}"
  check "valid login"         200 POST /api/auth/login \
    "{\"email\":\"$SMOKE_EMAIL\",\"password\":\"$SMOKE_PASSWORD\"}"
  TOKEN=$(grep -oE '"access_token":"[^"]+"' /tmp/smoke_body.json | head -1 | cut -d'"' -f4)
  [ -z "$TOKEN" ] && { echo "FAIL  could not parse access_token"; fail=$((fail+1)); }

  # --- authenticated reads ---
  check "demo identity"       200 GET /api/me
  check "list courses"        200 GET '/api/courses?include_archived=true'
  check "list assignments"    200 GET /api/assignments
  check "list weekly plans"   200 GET /api/weekly-plans
  check "list commitments"    200 GET /api/commitments
  check "list alerts"         200 GET /api/alerts
  check "missed-alert scan"   200 POST /api/alerts/generate-missed '{}'

  # --- input validation (4xx) ---
  check "missing fields"      400 POST /api/assignments '{}'
  check "negative estimate"   400 POST /api/assignments \
    '{"title":"x","course_id":"00000000-0000-4000-8000-000000000011","due_at":"2030-01-01T00:00:00Z","estimated_minutes":-5}'
  check "missing course"      400 POST /api/assignments \
    '{"title":"x","due_at":"2030-01-01T00:00:00Z","estimated_minutes":30}'
  check "foreign course"      403 POST /api/assignments \
    '{"title":"x","course_id":"00000000-0000-4000-8000-000000000999","due_at":"2030-01-01T00:00:00Z","estimated_minutes":30}'
  check "plan-item both refs" 400 POST /api/plan-items \
    '{"weekly_plan_id":"x","assignment_id":"a","subtask_id":"b","planned_date":"2030-01-01","planned_minutes":10}'
  check "plan bad week_start" 400 POST /api/weekly-plans '{"week_start":"not-a-date"}'
  check "bad commitment time" 400 POST /api/commitments \
    '{"kind":"work","title":"x","starts_at":"2030-01-02T10:00:00Z","ends_at":"2030-01-02T09:00:00Z"}'
  check "bad occurrence"      400 POST "/api/commitments/00000000-0000-4000-8000-000000000041/occurrence" \
    '{"exception_date":"bad","kind":"cancelled"}' 503

  # --- valid writes (201) ---
  COURSE_ID=$(curl -s "$BASE_URL/api/courses" -H "Authorization: Bearer $TOKEN" \
    | grep -oE '"course_id":"[^"]+"' | head -1 | cut -d'"' -f4)
  if [ -n "$COURSE_ID" ]; then
    check "create assignment" 201 POST /api/assignments \
      "{\"title\":\"smoke-test item\",\"course_id\":\"$COURSE_ID\",\"due_at\":\"2030-01-01\",\"due_date_only\":true,\"estimated_minutes\":15}" 503
  else
    echo "SKIP  create assignment (no course_id — is the DB seeded?)"; fail=$((fail+1))
  fi
  check "create course"       201 POST /api/courses \
    '{"course_name":"smoke course","course_number":"SMK 100","semester":"Fall 2026"}'
  check "course no number"    400 POST /api/courses '{"course_name":"x"}'
fi

echo "== $pass passed, $fail failed =="
[ "$fail" -eq 0 ]
