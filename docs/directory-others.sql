-- 📇 Staff Directory → 🏢 Others
-- People staff need to reach who don't use MJMConnect: reception, building
-- management, security, outside IT support… HR adds them in admin → Staff
-- Directory (＋ Add contact); staff see them at the bottom of 📇 Staff
-- Directory. No birthdays, no logins.
-- Run once in the Supabase SQL Editor. Safe to run again.

create table if not exists directory_contacts (
  id          bigint generated always as identity primary key,
  name        text not null,
  role        text,
  ext         text,
  phone       text,
  email       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

alter table directory_contacts enable row level security;
drop policy if exists "anon full access" on directory_contacts;
create policy "anon full access" on directory_contacts for all to anon using (true) with check (true);
