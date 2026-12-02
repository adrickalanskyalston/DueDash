-- ===========================================================================
-- 04_level3.sql — DueDash Level 3: additive migration (auth, date-only dues,
-- recurring-commitment exceptions)
--
-- ADDITIVE ONLY — safe on the existing seeded project. Never re-run
-- 01_schema.sql on a project with data (it drops tables). Run order:
--   fresh project: 01_schema.sql -> 02_seed.sql -> 03_rls.sql -> 04_level3.sql
--   existing project: just this file.
-- Idempotent (IF NOT EXISTS / DO blocks) — safe to re-run.
-- ===========================================================================

-- 1) Authenticated account -> Student linkage (BR-12/US-20) ------------------
-- One auth.users account maps to exactly one Student. Filled per account;
-- the API also matches by students.email as a fallback.
alter table public.students
    add column if not exists auth_user_id uuid;
create unique index if not exists students_auth_user_id_key
    on public.students(auth_user_id) where auth_user_id is not null;

-- 2) Date-only due dates (AT-04) ---------------------------------------------
-- due_at stays the stored timestamp; due_date_only = true means the student
-- entered a date with NO clock time. API stores 23:59:59 in the student's
-- time zone and the UI shows the date only (never a fabricated hour).
alter table public.assignments
    add column if not exists due_date_only boolean not null default false;

-- 3) Single-occurrence exceptions for recurring commitments (spec p.16) ------
-- One row = one commitment occurrence on one local date that was cancelled
-- or modified. The recurring series itself is untouched; expansion applies
-- these exceptions. kind: 'cancelled' | 'modified'.
create table if not exists public.commitment_exceptions (
    exception_id   uuid primary key default gen_random_uuid(),
    commitment_id  uuid not null references commitments(commitment_id) on delete cascade,
    exception_date date not null,
    kind           text not null check (kind in ('cancelled','modified')),
    new_title      text,
    new_starts_at  timestamptz,
    new_ends_at    timestamptz,
    created_at     timestamptz not null default now(),
    unique (commitment_id, exception_date),
    check (kind = 'cancelled' or (new_starts_at is not null and new_ends_at > new_starts_at))
);

alter table public.commitment_exceptions enable row level security;
do $$
begin
  if not exists (select 1 from pg_policies
                 where schemaname='public' and tablename='commitment_exceptions'
                   and policyname='service_role_all') then
    create policy service_role_all on public.commitment_exceptions
      for all to service_role using (true) with check (true);
  end if;
end $$;
revoke all on table public.commitment_exceptions from anon, authenticated;
grant select, insert, update, delete on table public.commitment_exceptions to service_role;

-- 4) Re-affirm the missed-alert dedupe index (from 01_schema.sql update) -----
create unique index if not exists alerts_one_alert_per_plan_item
    on alerts(student_id, plan_item_id) where plan_item_id is not null;

-- Verification:
--   select column_name from information_schema.columns
--    where table_schema='public' and table_name='students'
--      and column_name='auth_user_id';
--   select column_name from information_schema.columns
--    where table_schema='public' and table_name='assignments'
--      and column_name='due_date_only';
--   select count(*) from commitment_exceptions;  -- table exists
-- ===========================================================================
