-- 📇 Staff Directory + 🎂 birthday wish -- run once in the Supabase SQL Editor.
--
-- HR fills in each person's extension and birthday (day and month only --
-- no year, so nobody's age is kept) in admin -> Staff Details. Every staff
-- member sees name, email, Ext. and birthday in the staff app's Staff
-- Directory (js/staff-directory.js), except birthdays HR has hidden.
-- On their birthday, the first time they open the app they get the gift box
-- (js/birthday.js), and at 6:00 AM Malaysia time a notification unless
-- they've already opened the app (work-outing-reminders step 12).

alter table profiles add column if not exists ext                text;
alter table profiles add column if not exists birth_day          smallint;
alter table profiles add column if not exists birth_month        smallint;
alter table profiles add column if not exists hide_birthday      boolean not null default false;
alter table profiles add column if not exists birthday_wished_on date; -- the day the gift box was shown
alter table profiles add column if not exists birthday_pushed_on date; -- the day the 6 AM notification was sent

do $$ begin
  alter table profiles add constraint profiles_birth_day_check   check (birth_day   is null or birth_day   between 1 and 31);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table profiles add constraint profiles_birth_month_check check (birth_month is null or birth_month between 1 and 12);
exception when duplicate_object then null; end $$;
