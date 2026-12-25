-- Rebuild the practice tables to the teacher's simpler spec: tables and access rules only.
-- The earlier practice functions, triggers and enum types are removed; all three tables were empty.
-- Practice stays separate from makeup classes: nothing here touches balances, the ledger or makeup tables.
drop table public.practice_bookings;
drop table public.practice_slots;
drop table public.practice_slot_templates;
drop function public.generate_practice_slots_from_templates(date, date);
drop function public.book_practice_slot(uuid, uuid);
drop function public.book_practice_recurring(uuid, uuid);
drop function public.cancel_practice_booking(uuid, text);
drop function public.get_practice_participants(date);
drop function public.sync_practice_booking_counts();
drop function public.practice_slots_before_write();
drop function public._sync_practice_slot_counts(uuid, uuid);
drop type public.practice_slot_status;
drop type public.practice_booking_status;
drop type public.practice_booking_type;

-- 1. Weekly templates (weekday 0 = Sunday .. 6 = Saturday, same as student_class_schedules)
create table public.practice_slot_templates (
  id uuid primary key default gen_random_uuid(),
  weekday smallint not null check (weekday between 0 and 6),
  start_time time not null,
  end_time time not null,
  capacity integer not null check (capacity between 1 and 200),
  class_name text not null check (class_name in ('入門班', '初階班', '進階班')),
  location text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_time > start_time)
);
comment on table public.practice_slot_templates is '每週固定重複的練習時段範本；停用請用 is_active，不刪除';

revoke all on public.practice_slot_templates from anon, authenticated;
grant select, insert, update on public.practice_slot_templates to authenticated;
grant all on public.practice_slot_templates to service_role;
alter table public.practice_slot_templates enable row level security;

create policy "Admins read all practice templates, linked parents read active ones" on public.practice_slot_templates
  for select to authenticated
  using ((select public.has_role((select auth.uid()), 'admin'))
    or (is_active and (select public.parent_password_session())
      and (select exists (select 1 from public.parent_student_links where parent_user_id = (select auth.uid())))));
create policy "Admins create practice templates" on public.practice_slot_templates for insert to authenticated
  with check ((select public.has_role((select auth.uid()), 'admin')));
create policy "Admins update practice templates" on public.practice_slot_templates for update to authenticated
  using ((select public.has_role((select auth.uid()), 'admin')))
  with check ((select public.has_role((select auth.uid()), 'admin')));
create trigger practice_slot_templates_set_updated_at before update on public.practice_slot_templates
  for each row execute function public.set_updated_at();

-- 2. Dated slots
create table public.practice_slots (
  id uuid primary key default gen_random_uuid(),
  template_id uuid references public.practice_slot_templates(id) on delete set null,
  date date not null,
  start_time time not null,
  end_time time not null,
  capacity integer not null check (capacity between 1 and 200),
  class_name text check (class_name in ('入門班', '初階班', '進階班')),
  location text,
  booked_count integer not null default 0 check (booked_count >= 0),
  status text not null default 'open' check (status in ('open', 'cancelled', 'full')),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  check (end_time > start_time)
);
comment on table public.practice_slots is '具體某一天的練習時段；template_id 為 NULL 代表單次時段；deleted_at 有值代表已刪除（軟刪除）';
create unique index practice_slots_template_date_key on public.practice_slots (template_id, date) where template_id is not null;
create index practice_slots_date_idx on public.practice_slots (date);

-- 3. Bookings: confirmed on creation, no review, no balance changes
create table public.practice_bookings (
  id uuid primary key default gen_random_uuid(),
  slot_id uuid not null references public.practice_slots(id),
  student_id uuid not null references public.students(id) on delete cascade,
  booking_type text not null default 'one_off' check (booking_type in ('one_off', 'recurring')),
  status text not null default 'confirmed' check (status in ('confirmed', 'cancelled')),
  booked_at timestamptz not null default now(),
  cancelled_at timestamptz,
  created_at timestamptz not null default now()
);
comment on table public.practice_bookings is '練習預約：預約即確認、不需審核、不扣堂；取消請把 status 改成 cancelled';
create unique index practice_bookings_slot_student_key on public.practice_bookings (slot_id, student_id) where status = 'confirmed';
create index practice_bookings_student_id_idx on public.practice_bookings (student_id);

revoke all on public.practice_bookings from anon, authenticated;
grant select on public.practice_bookings to authenticated;
-- status, booked_at and created_at always start from their defaults, so a new booking is always confirmed
grant insert (slot_id, student_id, booking_type) on public.practice_bookings to authenticated;
grant update (status, cancelled_at) on public.practice_bookings to authenticated;
grant all on public.practice_bookings to service_role;
alter table public.practice_bookings enable row level security;

revoke all on public.practice_slots from anon, authenticated;
grant select, insert, update on public.practice_slots to authenticated;
grant all on public.practice_slots to service_role;
alter table public.practice_slots enable row level security;

-- Parents see open slots only. A policy here cannot also look at practice_bookings: the booking policy
-- checks the slot, and Postgres rejects policies that refer to each other as infinite recursion.
create policy "Admins read all practice slots, linked parents read open ones" on public.practice_slots
  for select to authenticated
  using ((select public.has_role((select auth.uid()), 'admin'))
    or (status = 'open' and deleted_at is null and (select public.parent_password_session())
      and (select exists (select 1 from public.parent_student_links where parent_user_id = (select auth.uid())))));
create policy "Admins create practice slots" on public.practice_slots for insert to authenticated
  with check ((select public.has_role((select auth.uid()), 'admin')));
create policy "Admins update practice slots" on public.practice_slots for update to authenticated
  using ((select public.has_role((select auth.uid()), 'admin')))
  with check ((select public.has_role((select auth.uid()), 'admin')));

create policy "Parents read own children practice bookings, admins read all" on public.practice_bookings
  for select to authenticated
  using ((select public.has_role((select auth.uid()), 'admin'))
    or ((select public.parent_password_session())
      and student_id in (select student_id from public.parent_student_links where parent_user_id = (select auth.uid()))));
-- Parents book only their own child, only into an open slot that is not deleted
create policy "Parents book own children into open practice slots, admins book anyone" on public.practice_bookings
  for insert to authenticated
  with check ((select public.has_role((select auth.uid()), 'admin'))
    or ((select public.parent_password_session())
      and student_id in (select student_id from public.parent_student_links where parent_user_id = (select auth.uid()))
      and slot_id in (select id from public.practice_slots where status = 'open' and deleted_at is null)));
-- Parents may only cancel; admins may also restore
create policy "Parents cancel own children practice bookings, admins update all" on public.practice_bookings
  for update to authenticated
  using ((select public.has_role((select auth.uid()), 'admin'))
    or ((select public.parent_password_session())
      and student_id in (select student_id from public.parent_student_links where parent_user_id = (select auth.uid()))))
  with check ((select public.has_role((select auth.uid()), 'admin'))
    or ((select public.parent_password_session()) and status = 'cancelled'
      and student_id in (select student_id from public.parent_student_links where parent_user_id = (select auth.uid()))));
