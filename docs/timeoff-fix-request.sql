-- Forgot to tap I'm Back: "Ask HR to fix my Time In" -- run once in the
-- Supabase SQL Editor.
--
-- When a personal Time Off trip is past the 2h (or 4h month) limit, I'm Back
-- is locked. If the staff member actually came back earlier, they can send
-- HR the time they came back and why (js/tab-timeoff.js). Nothing changes
-- until HR approves, uses another time, or rejects it in admin -> Time Off
-- Report. The work-outing-reminders Edge Function sends the 1h 45m
-- "Still out?" reminder and tells the staff member when HR has decided
-- (docs/work-outing-reminders-setup.md, steps 10-11).

alter table time_off_records add column if not exists fix_time_in      timestamptz; -- the time they say they came back
alter table time_off_records add column if not exists fix_reason       text;        -- why they didn't tap I'm Back
alter table time_off_records add column if not exists fix_requested_at timestamptz;
alter table time_off_records add column if not exists fix_status       text;        -- pending / approved / rejected
alter table time_off_records add column if not exists fix_reviewed_by  text;
alter table time_off_records add column if not exists fix_reviewed_at  timestamptz;
alter table time_off_records add column if not exists fix_notified_at  timestamptz; -- "HR fixed / didn't approve" push sent
alter table time_off_records add column if not exists still_out_notified_at timestamptz; -- 1h 45m reminder sent

do $$ begin
  alter table time_off_records add constraint time_off_records_fix_status_check
    check (fix_status is null or fix_status in ('pending', 'approved', 'rejected'));
exception when duplicate_object then null; end $$;

create index if not exists time_off_records_fix_status_idx on time_off_records (fix_status) where fix_status is not null;
