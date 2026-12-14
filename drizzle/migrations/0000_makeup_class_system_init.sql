
-- ========== Enums ==========
create type public.app_role as enum ('admin', 'parent');
create type public.balance_txn_type as enum ('add', 'regular_deduction', 'makeup_completed', 'manual_adjustment', 'reversal', 'no_show', 'cancellation');
create type public.slot_status as enum ('open', 'closed', 'cancelled');
create type public.booking_status as enum ('pending', 'approved', 'rejected', 'completed', 'cancelled', 'no_show');
create type public.attendance_status as enum ('attended', 'absent');

-- ========== Shared helpers ==========
create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ========== user_roles ==========
create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.app_role not null,
  created_at timestamptz not null default now(),
  unique (user_id, role)
);
grant select on public.user_roles to authenticated;
grant all on public.user_roles to service_role;
alter table public.user_roles enable row level security;

create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$$;
revoke execute on function public.has_role(uuid, public.app_role) from public, anon;
grant execute on function public.has_role(uuid, public.app_role) to authenticated, service_role;

create policy "Users read own roles, admins read all" on public.user_roles
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.has_role((select auth.uid()), 'admin')));

-- ========== profiles ==========
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  phone text unique,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;
grant all on public.profiles to service_role;
alter table public.profiles enable row level security;
create policy "Read own profile or admin" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select public.has_role((select auth.uid()), 'admin')));
create policy "Update own profile" on public.profiles
  for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
create trigger profiles_set_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- ========== students ==========
create table public.students (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  class_name text check (class_name is null or char_length(class_name) <= 60),
  is_active boolean not null default true,
  balance integer not null default 0 check (balance >= 0),
  used_classes integer not null default 0 check (used_classes >= 0),
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant select on public.students to authenticated;
grant insert (name, class_name, is_active, created_by) on public.students to authenticated;
grant update (name, class_name, is_active) on public.students to authenticated;
grant all on public.students to service_role;
alter table public.students enable row level security;
create trigger students_set_updated_at before update on public.students
  for each row execute function public.set_updated_at();

-- ========== parent_student_links ==========
create table public.parent_student_links (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  parent_phone text not null check (parent_phone ~ '^[0-9]{8,15}$'),
  parent_user_id uuid references public.profiles(id) on delete set null,
  relationship text check (relationship is null or char_length(relationship) <= 30),
  created_by uuid,
  created_at timestamptz not null default now(),
  unique (student_id, parent_phone)
);
create index parent_student_links_user_idx on public.parent_student_links (parent_user_id, student_id);
create index parent_student_links_phone_idx on public.parent_student_links (parent_phone);
grant select, delete on public.parent_student_links to authenticated;
grant insert (student_id, parent_phone, relationship, created_by) on public.parent_student_links to authenticated;
grant all on public.parent_student_links to service_role;
alter table public.parent_student_links enable row level security;

create policy "Parents read own links, admins read all" on public.parent_student_links
  for select to authenticated
  using (parent_user_id = (select auth.uid()) or (select public.has_role((select auth.uid()), 'admin')));
create policy "Admins create links" on public.parent_student_links
  for insert to authenticated
  with check ((select public.has_role((select auth.uid()), 'admin')));
create policy "Admins delete links" on public.parent_student_links
  for delete to authenticated
  using ((select public.has_role((select auth.uid()), 'admin')));

-- Resolve the parent account from the verified phone when a link is created.
create or replace function public.resolve_link_parent()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.parent_user_id := (select p.id from public.profiles p where p.phone = new.parent_phone limit 1);
  return new;
end $$;
create trigger parent_student_links_resolve before insert or update of parent_phone on public.parent_student_links
  for each row execute function public.resolve_link_parent();

-- students policies (after links exist)
create policy "Parents read linked students, admins read all" on public.students
  for select to authenticated
  using (
    (select public.has_role((select auth.uid()), 'admin'))
    or id in (select l.student_id from public.parent_student_links l where l.parent_user_id = (select auth.uid()))
  );
create policy "Admins create students" on public.students
  for insert to authenticated
  with check ((select public.has_role((select auth.uid()), 'admin')));
create policy "Admins update students" on public.students
  for update to authenticated
  using ((select public.has_role((select auth.uid()), 'admin')))
  with check ((select public.has_role((select auth.uid()), 'admin')));

-- ========== Auth user sync (profile + phone linking) ==========
create or replace function public.handle_auth_user_sync()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_phone text;
begin
  v_phone := case when new.phone_confirmed_at is not null then nullif(new.phone, '') end;
  insert into public.profiles (id, phone) values (new.id, v_phone)
  on conflict (id) do update set phone = excluded.phone;
  update public.parent_student_links set parent_user_id = null
    where parent_user_id = new.id and (v_phone is null or parent_phone <> v_phone);
  if v_phone is not null then
    update public.parent_student_links set parent_user_id = new.id
      where parent_phone = v_phone and parent_user_id is distinct from new.id;
  end if;
  return new;
end $$;
revoke execute on function public.handle_auth_user_sync() from public, anon, authenticated;
create trigger on_auth_user_created_sync after insert on auth.users
  for each row execute function public.handle_auth_user_sync();
create trigger on_auth_user_phone_sync after update of phone, phone_confirmed_at on auth.users
  for each row execute function public.handle_auth_user_sync();

-- ========== app_settings ==========
create table public.app_settings (
  id boolean primary key default true check (id),
  makeup_completion_deduction integer not null default 1 check (makeup_completion_deduction between 0 and 10),
  no_show_deduction integer not null default 0 check (no_show_deduction between 0 and 10),
  cancellation_deduction integer not null default 0 check (cancellation_deduction between 0 and 10),
  updated_by uuid,
  updated_at timestamptz not null default now()
);
grant select on public.app_settings to authenticated;
grant update (makeup_completion_deduction, no_show_deduction, cancellation_deduction, updated_by) on public.app_settings to authenticated;
grant all on public.app_settings to service_role;
alter table public.app_settings enable row level security;
create policy "Signed-in users read settings" on public.app_settings
  for select to authenticated using (true);
create policy "Admins update settings" on public.app_settings
  for update to authenticated
  using ((select public.has_role((select auth.uid()), 'admin')))
  with check ((select public.has_role((select auth.uid()), 'admin')));
create trigger app_settings_set_updated_at before update on public.app_settings
  for each row execute function public.set_updated_at();
insert into public.app_settings (id) values (true);

-- ========== makeup_slots ==========
create table public.makeup_slots (
  id uuid primary key default gen_random_uuid(),
  slot_date date not null,
  start_time time not null,
  end_time time not null,
  capacity integer not null check (capacity between 1 and 200),
  booked_count integer not null default 0 check (booked_count >= 0),
  location text check (location is null or char_length(location) <= 100),
  note text check (note is null or char_length(note) <= 500),
  status public.slot_status not null default 'open',
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_time > start_time),
  check (booked_count <= capacity)
);
create index makeup_slots_date_idx on public.makeup_slots (slot_date, start_time);
grant select on public.makeup_slots to authenticated;
grant insert (slot_date, start_time, end_time, capacity, location, note, status, created_by) on public.makeup_slots to authenticated;
grant update (slot_date, start_time, end_time, capacity, location, note, status) on public.makeup_slots to authenticated;
grant all on public.makeup_slots to service_role;
alter table public.makeup_slots enable row level security;
create policy "Linked parents and admins read slots" on public.makeup_slots
  for select to authenticated
  using (
    (select public.has_role((select auth.uid()), 'admin'))
    or (select exists (select 1 from public.parent_student_links l where l.parent_user_id = (select auth.uid())))
  );
create policy "Admins create slots" on public.makeup_slots
  for insert to authenticated
  with check ((select public.has_role((select auth.uid()), 'admin')));
create policy "Admins update slots" on public.makeup_slots
  for update to authenticated
  using ((select public.has_role((select auth.uid()), 'admin')))
  with check ((select public.has_role((select auth.uid()), 'admin')));
create trigger makeup_slots_set_updated_at before update on public.makeup_slots
  for each row execute function public.set_updated_at();

-- ========== makeup_bookings ==========
create table public.makeup_bookings (
  id uuid primary key default gen_random_uuid(),
  slot_id uuid not null references public.makeup_slots(id) on delete restrict,
  student_id uuid not null references public.students(id) on delete restrict,
  requested_by uuid,
  status public.booking_status not null default 'pending',
  parent_note text check (parent_note is null or char_length(parent_note) <= 300),
  admin_note text check (admin_note is null or char_length(admin_note) <= 300),
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index makeup_bookings_slot_idx on public.makeup_bookings (slot_id, status);
create index makeup_bookings_student_idx on public.makeup_bookings (student_id, created_at desc);
create index makeup_bookings_status_idx on public.makeup_bookings (status, created_at desc);
create unique index makeup_bookings_active_unique on public.makeup_bookings (slot_id, student_id)
  where status in ('pending', 'approved', 'completed', 'no_show');
grant select on public.makeup_bookings to authenticated;
grant all on public.makeup_bookings to service_role;
alter table public.makeup_bookings enable row level security;
create policy "Parents read own children bookings, admins read all" on public.makeup_bookings
  for select to authenticated
  using (
    (select public.has_role((select auth.uid()), 'admin'))
    or student_id in (select l.student_id from public.parent_student_links l where l.parent_user_id = (select auth.uid()))
  );
create trigger makeup_bookings_set_updated_at before update on public.makeup_bookings
  for each row execute function public.set_updated_at();

create or replace function public.sync_slot_booked_count()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op <> 'INSERT' then
    update public.makeup_slots s set booked_count = (
      select count(*) from public.makeup_bookings b
      where b.slot_id = old.slot_id and b.status in ('pending', 'approved', 'completed', 'no_show')
    ) where s.id = old.slot_id;
  end if;
  if tg_op <> 'DELETE' then
    update public.makeup_slots s set booked_count = (
      select count(*) from public.makeup_bookings b
      where b.slot_id = new.slot_id and b.status in ('pending', 'approved', 'completed', 'no_show')
    ) where s.id = new.slot_id;
  end if;
  return null;
end $$;
revoke execute on function public.sync_slot_booked_count() from public, anon, authenticated;
create trigger makeup_bookings_sync_count after insert or update of status, slot_id or delete on public.makeup_bookings
  for each row execute function public.sync_slot_booked_count();

-- ========== attendance_records ==========
create table public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null unique references public.makeup_bookings(id) on delete restrict,
  student_id uuid not null references public.students(id) on delete restrict,
  slot_id uuid not null references public.makeup_slots(id) on delete restrict,
  status public.attendance_status not null,
  note text check (note is null or char_length(note) <= 300),
  recorded_by uuid,
  recorded_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index attendance_records_student_idx on public.attendance_records (student_id, recorded_at desc);
create index attendance_records_slot_idx on public.attendance_records (slot_id);
grant select on public.attendance_records to authenticated;
grant all on public.attendance_records to service_role;
alter table public.attendance_records enable row level security;
create policy "Parents read own children attendance, admins read all" on public.attendance_records
  for select to authenticated
  using (
    (select public.has_role((select auth.uid()), 'admin'))
    or student_id in (select l.student_id from public.parent_student_links l where l.parent_user_id = (select auth.uid()))
  );
create trigger attendance_records_set_updated_at before update on public.attendance_records
  for each row execute function public.set_updated_at();

-- ========== class_balance_transactions (append-only ledger) ==========
create table public.class_balance_transactions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete restrict,
  type public.balance_txn_type not null,
  amount integer not null,
  balance_after integer not null,
  note text check (note is null or char_length(note) <= 300),
  booking_id uuid references public.makeup_bookings(id) on delete restrict,
  reverses_transaction_id uuid references public.class_balance_transactions(id) on delete restrict,
  created_by uuid,
  created_at timestamptz not null default now()
);
create index class_balance_transactions_student_idx on public.class_balance_transactions (student_id, created_at desc);
create index class_balance_transactions_booking_idx on public.class_balance_transactions (booking_id);
create unique index class_balance_transactions_reverses_unique on public.class_balance_transactions (reverses_transaction_id)
  where reverses_transaction_id is not null;
grant select on public.class_balance_transactions to authenticated;
grant select, insert on public.class_balance_transactions to service_role;
alter table public.class_balance_transactions enable row level security;
create policy "Parents read own children transactions, admins read all" on public.class_balance_transactions
  for select to authenticated
  using (
    (select public.has_role((select auth.uid()), 'admin'))
    or student_id in (select l.student_id from public.parent_student_links l where l.parent_user_id = (select auth.uid()))
  );

create or replace function public.prevent_ledger_mutation()
returns trigger language plpgsql set search_path = public as $$
begin
  raise exception '堂數異動紀錄不可修改或刪除，請以撤銷／退回方式更正';
end $$;
create trigger class_balance_transactions_immutable before update or delete on public.class_balance_transactions
  for each row execute function public.prevent_ledger_mutation();

-- ========== Internal ledger writer (not callable from the API) ==========
create or replace function public._post_balance_txn(
  p_student uuid, p_type public.balance_txn_type, p_amount integer, p_used_delta integer,
  p_note text, p_booking uuid, p_reverses uuid, p_actor uuid
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_balance integer;
  v_used integer;
  v_id uuid;
begin
  select balance, used_classes into v_balance, v_used from public.students where id = p_student for update;
  if not found then
    raise exception '找不到學生資料';
  end if;
  if v_balance + p_amount < 0 then
    raise exception '剩餘堂數不足：目前 % 堂，無法扣除 % 堂', v_balance, -p_amount;
  end if;
  update public.students
    set balance = v_balance + p_amount, used_classes = greatest(v_used + p_used_delta, 0)
    where id = p_student;
  insert into public.class_balance_transactions
    (student_id, type, amount, balance_after, note, booking_id, reverses_transaction_id, created_by)
  values
    (p_student, p_type, p_amount, v_balance + p_amount, nullif(btrim(coalesce(p_note, '')), ''), p_booking, p_reverses, p_actor)
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public._post_balance_txn(uuid, public.balance_txn_type, integer, integer, text, uuid, uuid, uuid) from public, anon, authenticated;

-- ========== Admin: post a balance transaction ==========
create or replace function public.admin_post_transaction(
  p_student uuid, p_type public.balance_txn_type, p_amount integer, p_note text
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not public.has_role(v_uid, 'admin') then
    raise exception '僅限管理員操作';
  end if;
  if p_amount is null or p_amount = 0 or abs(p_amount) > 500 then
    raise exception '堂數必須為 1 到 500 之間';
  end if;
  if p_type = 'add' then
    if p_amount < 0 then raise exception '增加堂數必須為正數'; end if;
    return public._post_balance_txn(p_student, 'add', p_amount, 0, p_note, null, null, v_uid);
  elsif p_type = 'regular_deduction' then
    if p_amount < 0 then raise exception '扣堂數請填正數'; end if;
    return public._post_balance_txn(p_student, 'regular_deduction', -p_amount, p_amount, p_note, null, null, v_uid);
  elsif p_type = 'manual_adjustment' then
    if nullif(btrim(coalesce(p_note, '')), '') is null then
      raise exception '人工調整必須填寫原因';
    end if;
    return public._post_balance_txn(p_student, 'manual_adjustment', p_amount, 0, p_note, null, null, v_uid);
  else
    raise exception '此異動類型不可手動建立';
  end if;
end $$;
revoke execute on function public.admin_post_transaction(uuid, public.balance_txn_type, integer, text) from public, anon;
grant execute on function public.admin_post_transaction(uuid, public.balance_txn_type, integer, text) to authenticated;

-- ========== Admin: reverse a transaction ==========
create or replace function public.admin_reverse_transaction(p_transaction uuid, p_note text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_txn public.class_balance_transactions%rowtype;
  v_used_delta integer := 0;
begin
  if v_uid is null or not public.has_role(v_uid, 'admin') then
    raise exception '僅限管理員操作';
  end if;
  select * into v_txn from public.class_balance_transactions where id = p_transaction;
  if not found then raise exception '找不到這筆異動紀錄'; end if;
  if v_txn.type = 'reversal' then raise exception '撤銷紀錄本身不可再撤銷'; end if;
  if v_txn.amount = 0 then raise exception '這筆紀錄沒有堂數變動，無需撤銷'; end if;
  if exists (select 1 from public.class_balance_transactions where reverses_transaction_id = p_transaction) then
    raise exception '這筆紀錄已經撤銷過了';
  end if;
  if v_txn.type in ('regular_deduction', 'makeup_completed', 'no_show', 'cancellation') then
    v_used_delta := v_txn.amount;
  end if;
  return public._post_balance_txn(v_txn.student_id, 'reversal', -v_txn.amount, v_used_delta, p_note, v_txn.booking_id, v_txn.id, v_uid);
end $$;
revoke execute on function public.admin_reverse_transaction(uuid, text) from public, anon;
grant execute on function public.admin_reverse_transaction(uuid, text) to authenticated;

-- ========== Parent: request a booking (capacity-safe) ==========
create or replace function public.request_makeup_booking(p_slot uuid, p_student uuid, p_note text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_slot public.makeup_slots%rowtype;
  v_active integer;
  v_id uuid;
begin
  if v_uid is null then raise exception '請先登入'; end if;
  if not exists (select 1 from public.parent_student_links where parent_user_id = v_uid and student_id = p_student) then
    raise exception '只能為已綁定的孩子預約';
  end if;
  if not exists (select 1 from public.students where id = p_student and is_active) then
    raise exception '此學生目前無法預約，請聯絡老師';
  end if;
  -- Lock the slot row so concurrent requests are checked one at a time.
  select * into v_slot from public.makeup_slots where id = p_slot for update;
  if not found then raise exception '找不到這個補課時段'; end if;
  if v_slot.status <> 'open' then raise exception '這個時段目前未開放預約'; end if;
  if ((v_slot.slot_date + v_slot.start_time) at time zone 'Asia/Taipei') <= now() then
    raise exception '這個時段已經開始或結束，無法預約';
  end if;
  if exists (
    select 1 from public.makeup_bookings
    where slot_id = p_slot and student_id = p_student and status in ('pending', 'approved', 'completed', 'no_show')
  ) then
    raise exception '這位孩子已經預約過這個時段';
  end if;
  select count(*) into v_active from public.makeup_bookings
    where slot_id = p_slot and status in ('pending', 'approved', 'completed', 'no_show');
  if v_active >= v_slot.capacity then
    raise exception '這個時段名額已滿';
  end if;
  insert into public.makeup_bookings (slot_id, student_id, requested_by, status, parent_note)
  values (p_slot, p_student, v_uid, 'pending', nullif(btrim(coalesce(p_note, '')), ''))
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.request_makeup_booking(uuid, uuid, text) from public, anon;
grant execute on function public.request_makeup_booking(uuid, uuid, text) to authenticated;

-- ========== Parent: cancel own booking ==========
create or replace function public.cancel_my_booking(p_booking uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_booking public.makeup_bookings%rowtype;
  v_slot public.makeup_slots%rowtype;
  v_rule integer;
  v_balance integer;
  v_deduct integer;
begin
  if v_uid is null then raise exception '請先登入'; end if;
  select * into v_booking from public.makeup_bookings where id = p_booking for update;
  if not found then raise exception '找不到這筆預約'; end if;
  if not exists (select 1 from public.parent_student_links where parent_user_id = v_uid and student_id = v_booking.student_id) then
    raise exception '只能取消自己孩子的預約';
  end if;
  if v_booking.status not in ('pending', 'approved') then
    raise exception '這筆預約目前的狀態無法取消';
  end if;
  select * into v_slot from public.makeup_slots where id = v_booking.slot_id;
  if ((v_slot.slot_date + v_slot.start_time) at time zone 'Asia/Taipei') <= now() then
    raise exception '補課時段已開始，請直接聯絡老師';
  end if;
  update public.makeup_bookings set status = 'cancelled' where id = p_booking;
  select cancellation_deduction into v_rule from public.app_settings where id;
  select balance into v_balance from public.students where id = v_booking.student_id for update;
  v_deduct := least(coalesce(v_rule, 0), v_balance);
  perform public._post_balance_txn(v_booking.student_id, 'cancellation', -v_deduct, v_deduct, '家長取消預約', p_booking, null, v_uid);
end $$;
revoke execute on function public.cancel_my_booking(uuid) from public, anon;
grant execute on function public.cancel_my_booking(uuid) to authenticated;

-- ========== Admin: review / cancel a booking ==========
create or replace function public.admin_review_booking(p_booking uuid, p_action text, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_booking public.makeup_bookings%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if v_uid is null or not public.has_role(v_uid, 'admin') then
    raise exception '僅限管理員操作';
  end if;
  select * into v_booking from public.makeup_bookings where id = p_booking for update;
  if not found then raise exception '找不到這筆預約'; end if;
  if p_action = 'approve' then
    if v_booking.status <> 'pending' then raise exception '只有待審核的預約可以核准'; end if;
    update public.makeup_bookings set status = 'approved', reviewed_by = v_uid, reviewed_at = now(),
      admin_note = coalesce(v_note, admin_note) where id = p_booking;
  elsif p_action = 'reject' then
    if v_booking.status <> 'pending' then raise exception '只有待審核的預約可以拒絕'; end if;
    update public.makeup_bookings set status = 'rejected', reviewed_by = v_uid, reviewed_at = now(),
      admin_note = coalesce(v_note, admin_note) where id = p_booking;
  elsif p_action = 'cancel' then
    if v_booking.status not in ('pending', 'approved') then raise exception '這筆預約目前的狀態無法取消'; end if;
    update public.makeup_bookings set status = 'cancelled', reviewed_by = v_uid, reviewed_at = now(),
      admin_note = coalesce(v_note, admin_note) where id = p_booking;
    perform public._post_balance_txn(v_booking.student_id, 'cancellation', 0, 0,
      coalesce('老師取消預約：' || v_note, '老師取消預約'), p_booking, null, v_uid);
  else
    raise exception '不支援的操作';
  end if;
end $$;
revoke execute on function public.admin_review_booking(uuid, text, text) from public, anon;
grant execute on function public.admin_review_booking(uuid, text, text) to authenticated;

-- ========== Admin: record attendance ==========
create or replace function public.admin_record_attendance(p_booking uuid, p_status public.attendance_status, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_booking public.makeup_bookings%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_rule integer;
  v_balance integer;
  v_deduct integer;
begin
  if v_uid is null or not public.has_role(v_uid, 'admin') then
    raise exception '僅限管理員操作';
  end if;
  select * into v_booking from public.makeup_bookings where id = p_booking for update;
  if not found then raise exception '找不到這筆預約'; end if;
  if v_booking.status <> 'approved' then
    raise exception '只有已核准的預約可以登記出席';
  end if;
  insert into public.attendance_records (booking_id, student_id, slot_id, status, note, recorded_by)
  values (p_booking, v_booking.student_id, v_booking.slot_id, p_status, v_note, v_uid)
  on conflict (booking_id) do update
    set status = excluded.status, note = excluded.note, recorded_by = excluded.recorded_by, recorded_at = now();
  if p_status = 'absent' then
    update public.makeup_bookings set status = 'no_show' where id = p_booking;
    select no_show_deduction into v_rule from public.app_settings where id;
    select balance into v_balance from public.students where id = v_booking.student_id for update;
    v_deduct := least(coalesce(v_rule, 0), v_balance);
    perform public._post_balance_txn(v_booking.student_id, 'no_show', -v_deduct, v_deduct,
      coalesce('補課未到：' || v_note, '補課未到'), p_booking, null, v_uid);
  end if;
end $$;
revoke execute on function public.admin_record_attendance(uuid, public.attendance_status, text) from public, anon;
grant execute on function public.admin_record_attendance(uuid, public.attendance_status, text) to authenticated;

-- ========== Admin: complete a makeup (the only place a makeup deducts classes) ==========
create or replace function public.admin_complete_booking(p_booking uuid, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_booking public.makeup_bookings%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_rule integer;
begin
  if v_uid is null or not public.has_role(v_uid, 'admin') then
    raise exception '僅限管理員操作';
  end if;
  select * into v_booking from public.makeup_bookings where id = p_booking for update;
  if not found then raise exception '找不到這筆預約'; end if;
  if v_booking.status <> 'approved' then
    raise exception '只有已核准的預約可以登記完成';
  end if;
  insert into public.attendance_records (booking_id, student_id, slot_id, status, note, recorded_by)
  values (p_booking, v_booking.student_id, v_booking.slot_id, 'attended', v_note, v_uid)
  on conflict (booking_id) do update
    set status = 'attended', recorded_by = excluded.recorded_by, recorded_at = now();
  update public.makeup_bookings set status = 'completed' where id = p_booking;
  select makeup_completion_deduction into v_rule from public.app_settings where id;
  v_rule := coalesce(v_rule, 1);
  perform public._post_balance_txn(v_booking.student_id, 'makeup_completed', -v_rule, v_rule,
    coalesce('補課完成：' || v_note, '補課完成'), p_booking, null, v_uid);
end $$;
revoke execute on function public.admin_complete_booking(uuid, text) from public, anon;
grant execute on function public.admin_complete_booking(uuid, text) to authenticated;

-- ========== First admin bootstrap (server-only) ==========
create or replace function public.bootstrap_first_admin(p_user uuid)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  lock table public.user_roles in share row exclusive mode;
  if exists (select 1 from public.user_roles where role = 'admin') then
    return false;
  end if;
  insert into public.user_roles (user_id, role) values (p_user, 'admin');
  return true;
end $$;
revoke execute on function public.bootstrap_first_admin(uuid) from public, anon, authenticated;
grant execute on function public.bootstrap_first_admin(uuid) to service_role;

create or replace function public.admin_exists()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where role = 'admin')
$$;
revoke execute on function public.admin_exists() from public, anon;
grant execute on function public.admin_exists() to authenticated, service_role;
