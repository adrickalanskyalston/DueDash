-- ===========================================================================
-- 05_view_due_date_only.sql — expose due_date_only through assignment_display
--
-- The view was created in 01_schema.sql before 04_level3.sql added the
-- column, so reads through the view never return it and the UI can't tell a
-- date-only due from a timed one (AT-04: never show a fabricated hour).
-- CREATE OR REPLACE preserves the view's RLS options and service-role grant
-- (new column must be appended LAST — Postgres requirement).
-- Run AFTER 04_level3.sql. Safe to re-run.
-- ===========================================================================
create or replace view public.assignment_display as
select
    a.assignment_id,
    a.course_id,
    c.student_id,
    a.title,
    a.due_at,
    a.estimated_minutes,
    a.estimate_note,
    a.progress_state,
    a.completed_at,
    case
        when a.progress_state = 'completed' then 'Completed'
        when a.due_at < now()               then 'Overdue'
        when a.progress_state = 'in_progress' then 'In Progress'
        else 'Not Started'
    end as display_state,
    a.due_date_only
from assignments a
join courses c on c.course_id = a.course_id
where a.deleted_at is null;
