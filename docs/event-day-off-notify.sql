-- Event Day Off: notifications + HR "Change date".
-- Run this once in the Supabase SQL Editor (project hbxzbowkucpqlhxdomap),
-- after docs/event-day-off-schema.sql. Then update the work-outing-reminders
-- Edge Function with the code in docs/work-outing-reminders-setup.md (it
-- sends these notifications too, from the same every-minute timer).
--
-- Notifications (only to the staff member the credit belongs to):
--   1. "🏆 You've been given an Event Day Off" -- when HR grants it.
--   2. "⏳ Your Event Day Off expires in 10 days", then "⏳ Final reminder:
--      ... expires in 3 days" -- 9:00 AM Malaysia time, only while no day
--      has been picked.
--   3. "📅 Your Event Day Off was moved" -- when HR changes the date.
--   4. "📅 Reminder: your Event Day Off is on Tue 8 Dec" -- 9:00 AM, 2 days
--      before the day the staff member picked.
--
-- Until this has been run, granting and picking a date keep working as
-- before; only HR's "Change date" says it isn't switched on yet.

alter table event_day_off_credits add column if not exists granted_notified_at timestamptz;   -- "you've been given" sent
alter table event_day_off_credits add column if not exists expiry_notified_at timestamptz;    -- "expires in 10 days" sent (cleared when the use-by date changes)
alter table event_day_off_credits add column if not exists expiry_final_notified_at timestamptz; -- "final reminder: expires in 3 days" sent (same)
alter table event_day_off_credits add column if not exists day_reminded_for date;            -- the picked day the "coming up" reminder was sent for
alter table event_day_off_credits add column if not exists hr_changed_at timestamptz;         -- last date change made by HR
alter table event_day_off_credits add column if not exists hr_changed_by text;
alter table event_day_off_credits add column if not exists hr_change_from date;               -- the date before HR changed it
alter table event_day_off_credits add column if not exists hr_change_to date;                 -- the new date (null = cleared, staff picks again)
alter table event_day_off_credits add column if not exists hr_change_note text;
alter table event_day_off_credits add column if not exists hr_change_notified_at timestamptz; -- "was moved" sent (cleared on each HR change)

-- Credits granted before today don't get a "you've been given" notification.
update event_day_off_credits set granted_notified_at = now() where granted_notified_at is null;
