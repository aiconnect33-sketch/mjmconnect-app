-- 🚶 "Still out?" 50-minute reminder (work-outing-reminders step 13)
-- Run once in the Supabase SQL Editor. Safe to run again.
--
-- 50 minutes into a personal Time Off nobody has tapped I'm Back on, the
-- staff member gets: "Tap I'm Back before 3:18 PM to keep it at 1h."
-- This column records that the reminder was sent, so it goes once per trip.

alter table time_off_records add column if not exists hour_notified_at timestamptz;
