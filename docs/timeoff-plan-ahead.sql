-- Personal Time Off planned ahead -- run once in the Supabase SQL Editor.
--
-- A trip keyed in for a later time is kept in time_off_reminders (the old
-- Plan Ahead table, already there) until its start time, so nothing that
-- reads time_off_records sees a trip that hasn't started. At the planned
-- time it becomes a normal time_off_records row, either by the
-- work-outing-reminders Edge Function (every minute) or by the app when it's
-- opened. See js/timeoff-plan.js and docs/work-outing-reminders-setup.md.

-- The planned start, kept on the real record so it shows "(as planned)"
-- and so "I didn't go -- cancel, no charge" is offered for 30 minutes.
alter table time_off_records add column if not exists planned_time_out timestamptz;

-- When the "Your Time Off starts at 3:00 PM" reminder was sent (cleared when
-- the time is changed, so the new time gets its own reminder).
alter table time_off_reminders add column if not exists start_reminded_at timestamptz;
