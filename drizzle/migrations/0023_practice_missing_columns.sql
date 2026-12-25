-- Adds the two columns the practice tables were missing. Existing tables, functions and bookings stay as they are.

-- Soft delete for practice slots, the same idea as makeup_slots.deleted_at.
alter table public.practice_slots add column deleted_at timestamptz;
comment on column public.practice_slots.deleted_at is '有值代表老師已刪除這個練習時段（軟刪除）；刪除時 status 必須同時是 cancelled';
-- A deleted slot is always cancelled, so the booking and participant functions already skip it.
alter table public.practice_slots add constraint practice_slots_deleted_is_cancelled
  check (deleted_at is null or status = 'cancelled');
grant update (deleted_at) on public.practice_slots to authenticated;

-- Parents no longer see deleted slots; teachers still see everything.
alter policy "Linked parents and admins read practice slots" on public.practice_slots
  using ((select public.has_role((select auth.uid()), 'admin'::public.app_role))
    or (deleted_at is null and (select public.parent_password_session())
      and (select exists (select 1 from public.parent_student_links where parent_user_id = (select auth.uid())))));

-- When the booking row was created. booked_at stays the time the booking was made.
alter table public.practice_bookings add column created_at timestamptz not null default now();