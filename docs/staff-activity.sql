-- 👀 Staff Activity (admin → Staff Activity, Super Admin only)
-- When each person last used MJMConnect, and on which device. The app sets
-- these when someone opens or uses it, at most once every 15 minutes
-- (js/activity.js). Which screens they look at is not recorded.
--   last_device: 'app' (phone, app installed), 'browser' (phone browser)
--                or 'laptop'.
-- Run once in the Supabase SQL Editor. Safe to run again.

alter table profiles add column if not exists last_active_at timestamptz;
alter table profiles add column if not exists last_device text;
