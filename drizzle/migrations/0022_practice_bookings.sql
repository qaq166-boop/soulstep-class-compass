-- Practice bookings: separate from makeup classes. Practice never touches balances, the ledger or makeup rules,
-- and a booking is confirmed the moment it is made.
create type public.practice_slot_status as enum ('open', 'full', 'cancelled');
create type public.practice_booking_status as enum ('confirmed', 'cancelled');
create type public.practice_booking_type as enum ('one_off', 'recurring');

-- Weekly recurring practice times. Unlike makeup templates, the class may be NULL: open to every class.
create table public.practice_slot_templates (
  id uuid primary key default gen_random_uuid(),
  weekday smallint not null constraint practice_slot_templates_weekday_check check (weekday between 0 and 6), -- 0 = Sunday
  start_time time not null,
  end_time time not null,
  capacity integer not null constraint practice_slot_templates_capacity_check check (capacity between 1 and 200),
  class_name text constraint practice_slot_templates_class_name_check check (class_name is null or class_name in ('入門班', '初階班', '進階班')),
  location text constraint practice_slot_templates_location_check check (location is null or char_length(location) <= 100),
  is_active boolean not null default true,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint practice_slot_templates_time_check check (end_time > start_time)
);
comment on table public.practice_slot_templates is '每週固定重複的練習時段範本；class_name 為 NULL 代表不限班級';

-- The platform's default privileges open new tables to anon and authenticated, so start from nothing.
-- Writes are granted column by column. There is no delete: a template is switched off instead.
revoke all on public.practice_slot_templates from anon, authenticated;
grant select on public.practice_slot_templates to authenticated;
grant insert (weekday, start_time, end_time, capacity, class_name, location, is_active, created_by) on public.practice_slot_templates to authenticated;
grant update (weekday, start_time, end_time, capacity, class_name, location, is_active) on public.practice_slot_templates to authenticated;
grant all on public.practice_slot_templates to service_role;

alter table public.practice_slot_templates enable row level security;

-- Parents and adult students read templates too: a fixed weekly booking is made against a template.
create policy "Linked parents and admins read practice templates" on public.practice_slot_templates for select to authenticated
  using ((select public.has_role((select auth.uid()), 'admin'::public.app_role))
    or ((select public.parent_password_session())
      and (select exists (select 1 from public.parent_student_links where parent_user_id = (select auth.uid())))));
create policy "Admins create practice templates" on public.practice_slot_templates for insert to authenticated
  with check ((select public.has_role((select auth.uid()), 'admin'::public.app_role)));
create policy "Admins update practice templates" on public.practice_slot_templates for update to authenticated
  using ((select public.has_role((select auth.uid()), 'admin'::public.app_role)))
  with check ((select public.has_role((select auth.uid()), 'admin'::public.app_role)));

create trigger practice_slot_templates_set_updated_at before update on public.practice_slot_templates
  for each row execute function public.set_updated_at();

-- One practice time on one date. template_id is set only by the generator; one-off slots keep NULL.
create table public.practice_slots (
  id uuid primary key default gen_random_uuid(),
  template_id uuid references public.practice_slot_templates(id) on delete set null,
  slot_date date not null,
  start_time time not null,
  end_time time not null,
  capacity integer not null constraint practice_slots_capacity_check check (capacity between 1 and 200),
  class_name text constraint practice_slots_class_name_check check (class_name is null or class_name in ('入門班', '初階班', '進階班')),
  location text constraint practice_slots_location_check check (location is null or char_length(location) <= 100),
  status public.practice_slot_status not null default 'open',
  booked_count integer not null default 0 constraint practice_slots_booked_count_check check (booked_count >= 0),
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint practice_slots_time_check check (end_time > start_time)
);
comment on table public.practice_slots is '具體某一天的練習時段；template_id 為 NULL 代表老師手動建立的單次時段';
comment on column public.practice_slots.booked_count is '單次預約數＋該範本的固定時段預約數，由系統維護';
comment on column public.practice_slots.status is 'open／full 由系統依名額自動切換；cancelled 由老師設定';
-- One slot per template and date: this is what makes generation idempotent.
create unique index practice_slots_template_date_key on public.practice_slots (template_id, slot_date) where template_id is not null;
create index practice_slots_slot_date_idx on public.practice_slots (slot_date);

revoke all on public.practice_slots from anon, authenticated;
grant select on public.practice_slots to authenticated;
grant insert (slot_date, start_time, end_time, capacity, class_name, location, status, created_by) on public.practice_slots to authenticated;
grant update (slot_date, start_time, end_time, capacity, class_name, location, status) on public.practice_slots to authenticated;
grant all on public.practice_slots to service_role;

alter table public.practice_slots enable row level security;

create policy "Linked parents and admins read practice slots" on public.practice_slots for select to authenticated
  using ((select public.has_role((select auth.uid()), 'admin'::public.app_role))
    or ((select public.parent_password_session())
      and (select exists (select 1 from public.parent_student_links where parent_user_id = (select auth.uid())))));
create policy "Admins create practice slots" on public.practice_slots for insert to authenticated
  with check ((select public.has_role((select auth.uid()), 'admin'::public.app_role)));
create policy "Admins update practice slots" on public.practice_slots for update to authenticated
  using ((select public.has_role((select auth.uid()), 'admin'::public.app_role)))
  with check ((select public.has_role((select auth.uid()), 'admin'::public.app_role)));

-- One table for both kinds: a one-off booking points at a slot, a recurring one at a template (every week until cancelled).
create table public.practice_bookings (
  id uuid primary key default gen_random_uuid(),
  booking_type public.practice_booking_type not null,
  slot_id uuid references public.practice_slots(id),
  template_id uuid references public.practice_slot_templates(id),
  -- Deleting a student removes their practice bookings, so admin_delete_student keeps working.
  student_id uuid not null references public.students(id) on delete cascade,
  status public.practice_booking_status not null default 'confirmed',
  booked_at timestamptz not null default now(),
  booked_by uuid,
  cancelled_at timestamptz,
  cancelled_by uuid,
  cancel_note text,
  constraint practice_bookings_target_check check (
    (booking_type = 'one_off' and slot_id is not null and template_id is null)
    or (booking_type = 'recurring' and template_id is not null and slot_id is null))
);
comment on table public.practice_bookings is '練習預約：one_off 指向單一時段，recurring 指向每週範本（無限期直到取消）；不扣堂、不需審核';
create unique index practice_bookings_slot_student_key on public.practice_bookings (slot_id, student_id)
  where status = 'confirmed' and slot_id is not null;
create unique index practice_bookings_template_student_key on public.practice_bookings (template_id, student_id)
  where status = 'confirmed' and template_id is not null;
create index practice_bookings_student_id_idx on public.practice_bookings (student_id);

-- Read only: every write goes through the SECURITY DEFINER functions below.
revoke all on public.practice_bookings from anon, authenticated;
grant select on public.practice_bookings to authenticated;
grant all on public.practice_bookings to service_role;

alter table public.practice_bookings enable row level security;

create policy "Parents read own children practice bookings, admins read all" on public.practice_bookings for select to authenticated
  using ((select public.has_role((select auth.uid()), 'admin'::public.app_role))
    or ((select public.parent_password_session())
      and student_id in (select student_id from public.parent_student_links where parent_user_id = (select auth.uid()))));

-- Keeps booked_count on the given slot, or on today's and later slots of the given template, in step with the bookings.
create function public._sync_practice_slot_counts(p_slot uuid, p_template uuid)
 returns void
 language sql
 security definer
 set search_path to 'public'
as $function$
  update public.practice_slots s
  set booked_count =
      (select count(*) from public.practice_bookings b where b.status = 'confirmed' and b.slot_id = s.id)
    + (select count(*) from public.practice_bookings b where b.status = 'confirmed' and b.template_id = s.template_id)
  where s.id = p_slot
    or (s.template_id = p_template and s.slot_date >= (now() at time zone 'Asia/Taipei')::date);
$function$;

create function public.sync_practice_booking_counts()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if tg_op <> 'INSERT' then perform public._sync_practice_slot_counts(old.slot_id, old.template_id); end if;
  if tg_op <> 'DELETE' then perform public._sync_practice_slot_counts(new.slot_id, new.template_id); end if;
  return null;
end $function$;

create trigger practice_bookings_sync_counts after insert or update or delete on public.practice_bookings
  for each row execute function public.sync_practice_booking_counts();

-- A new slot starts with the template's fixed weekly bookings. open and full follow the count; cancelled is left alone.
create function public.practice_slots_before_write()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if tg_op = 'INSERT' then
    new.booked_count := (select count(*) from public.practice_bookings b
                         where b.status = 'confirmed' and b.template_id = new.template_id);
  else
    new.updated_at := now();
  end if;
  if new.status <> 'cancelled' then
    new.status := case when new.booked_count >= new.capacity then 'full' else 'open' end;
  end if;
  return new;
end $function$;

create trigger practice_slots_before_write before insert or update on public.practice_slots
  for each row execute function public.practice_slots_before_write();

revoke execute on function public._sync_practice_slot_counts(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.sync_practice_booking_counts() from public, anon, authenticated;
revoke execute on function public.practice_slots_before_write() from public, anon, authenticated;

create function public.generate_practice_slots_from_templates(p_from date, p_to date)
 returns integer
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_today date := (now() at time zone 'Asia/Taipei')::date;
  v_count integer;
begin
  if v_uid is null or not public.has_role(v_uid, 'admin') then
    raise exception '僅限管理員操作';
  end if;
  if p_from is null or p_to is null then raise exception '請指定起訖日期'; end if;
  if p_to < p_from then raise exception '結束日期不可早於開始日期'; end if;
  if p_to - p_from > 366 then raise exception '一次最多只能產生一年內的練習時段'; end if;

  -- Past dates are skipped. A date that already has a slot from the same template is left as it is,
  -- including one the teacher cancelled or edited.
  insert into public.practice_slots (template_id, slot_date, start_time, end_time, capacity, class_name, location, status, created_by)
  select t.id, g.d::date, t.start_time, t.end_time, t.capacity, t.class_name, t.location, 'open', v_uid
  from public.practice_slot_templates t
  cross join generate_series(greatest(p_from, v_today)::timestamp, p_to::timestamp, interval '1 day') as g(d)
  where t.is_active and extract(dow from g.d)::int = t.weekday
  order by g.d, t.start_time, t.id
  on conflict (template_id, slot_date) where template_id is not null do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end $function$;

create function public.book_practice_slot(p_slot_id uuid, p_student_id uuid)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_template uuid;
  v_slot public.practice_slots%rowtype;
  v_class text;
  v_taken integer;
  v_id uuid;
begin
  if v_uid is null then raise exception '請先登入'; end if;
  if not public.has_role(v_uid, 'admin') and not public.parent_password_session() then
    raise exception '請使用手機號碼與密碼登入，或聯絡老師確認帳號';
  end if;
  if not exists (select 1 from public.parent_student_links where parent_user_id = v_uid and student_id = p_student_id) then
    raise exception '只能為已綁定的孩子預約';
  end if;
  if not exists (select 1 from public.students where id = p_student_id and is_active) then
    raise exception '此學生目前無法預約，請聯絡老師';
  end if;
  -- Lock order is always template, then slot, so a fixed weekly booking made at the same moment waits its turn.
  select template_id into v_template from public.practice_slots where id = p_slot_id;
  if not found then raise exception '找不到這個練習時段'; end if;
  if v_template is not null then
    perform 1 from public.practice_slot_templates where id = v_template for share;
  end if;
  select * into v_slot from public.practice_slots where id = p_slot_id for update;
  if v_slot.status = 'cancelled' then raise exception '這個練習時段已取消'; end if;
  if ((v_slot.slot_date + v_slot.start_time) at time zone 'Asia/Taipei') <= now() then
    raise exception '這個練習時段已經開始或結束，無法預約';
  end if;
  -- A slot with a class only takes students of that class; a slot without one takes everyone.
  if v_slot.class_name is not null then
    select nullif(btrim(class_name), '') into v_class from public.students where id = p_student_id;
    if v_class is distinct from v_slot.class_name then
      raise exception '此練習時段是給%的，請選擇符合班級的時段', v_slot.class_name;
    end if;
  end if;
  if exists (select 1 from public.practice_bookings
             where slot_id = p_slot_id and student_id = p_student_id and status = 'confirmed') then
    raise exception '這位孩子已經預約過這個練習時段';
  end if;
  if exists (select 1 from public.practice_bookings
             where template_id = v_slot.template_id and student_id = p_student_id and status = 'confirmed') then
    raise exception '這位孩子已經固定預約這個練習時段';
  end if;
  select (select count(*) from public.practice_bookings where slot_id = p_slot_id and status = 'confirmed')
       + (select count(*) from public.practice_bookings where template_id = v_slot.template_id and status = 'confirmed')
    into v_taken;
  if v_taken >= v_slot.capacity then raise exception '這個練習時段名額已滿'; end if;
  insert into public.practice_bookings (booking_type, slot_id, student_id, status, booked_by)
  values ('one_off', p_slot_id, p_student_id, 'confirmed', v_uid)
  returning id into v_id;
  return v_id;
end $function$;

create function public.book_practice_recurring(p_template_id uuid, p_student_id uuid)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_template public.practice_slot_templates%rowtype;
  v_class text;
  v_taken integer;
  v_id uuid;
begin
  if v_uid is null then raise exception '請先登入'; end if;
  if not public.has_role(v_uid, 'admin') and not public.parent_password_session() then
    raise exception '請使用手機號碼與密碼登入，或聯絡老師確認帳號';
  end if;
  if not exists (select 1 from public.parent_student_links where parent_user_id = v_uid and student_id = p_student_id) then
    raise exception '只能為已綁定的孩子預約';
  end if;
  if not exists (select 1 from public.students where id = p_student_id and is_active) then
    raise exception '此學生目前無法預約，請聯絡老師';
  end if;
  select * into v_template from public.practice_slot_templates where id = p_template_id for update;
  if not found then raise exception '找不到這個固定練習時段'; end if;
  if not v_template.is_active then raise exception '這個固定練習時段已停用'; end if;
  if v_template.class_name is not null then
    select nullif(btrim(class_name), '') into v_class from public.students where id = p_student_id;
    if v_class is distinct from v_template.class_name then
      raise exception '此練習時段是給%的，請選擇符合班級的時段', v_template.class_name;
    end if;
  end if;
  if exists (select 1 from public.practice_bookings
             where template_id = p_template_id and student_id = p_student_id and status = 'confirmed') then
    raise exception '這位孩子已經固定預約這個練習時段';
  end if;
  -- A fixed weekly booking holds one place every week.
  select count(*) into v_taken from public.practice_bookings where template_id = p_template_id and status = 'confirmed';
  if v_taken >= v_template.capacity then raise exception '這個固定練習時段名額已滿'; end if;

  -- The same student's single bookings on this template's coming dates are folded into the weekly one,
  -- so the student is never counted twice.
  update public.practice_bookings b
    set status = 'cancelled', cancelled_at = now(), cancelled_by = v_uid, cancel_note = '已改為固定時段預約'
    from public.practice_slots s
    where b.slot_id = s.id and s.template_id = p_template_id and b.student_id = p_student_id and b.status = 'confirmed'
      and s.slot_date >= (now() at time zone 'Asia/Taipei')::date;

  insert into public.practice_bookings (booking_type, template_id, student_id, status, booked_by)
  values ('recurring', p_template_id, p_student_id, 'confirmed', v_uid)
  returning id into v_id;
  return v_id;
end $function$;

create function public.cancel_practice_booking(p_booking_id uuid, p_note text)
 returns boolean
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_admin boolean;
  v_booking public.practice_bookings%rowtype;
begin
  if v_uid is null then raise exception '請先登入'; end if;
  v_admin := public.has_role(v_uid, 'admin');
  if not v_admin and not public.parent_password_session() then
    raise exception '請使用手機號碼與密碼登入，或聯絡老師確認帳號';
  end if;
  select * into v_booking from public.practice_bookings where id = p_booking_id for update;
  -- A booking of someone else's child reads the same as a missing one.
  if not found or (not v_admin and not exists (
    select 1 from public.parent_student_links where parent_user_id = v_uid and student_id = v_booking.student_id)) then
    raise exception '找不到這筆練習預約';
  end if;
  if v_booking.status = 'cancelled' then raise exception '這筆練習預約已經取消'; end if;
  update public.practice_bookings
    set status = 'cancelled', cancelled_at = now(), cancelled_by = v_uid,
        cancel_note = nullif(btrim(coalesce(p_note, '')), '')
    where id = p_booking_id;
  return true;
end $function$;

create function public.get_practice_participants(p_date date)
 returns table (booking_id uuid, booking_type public.practice_booking_type, student_id uuid, student_name text,
   class_name text, start_time time, end_time time, location text, slot_id uuid, template_id uuid)
 language plpgsql
 stable
 security definer
 set search_path to 'public'
as $function$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not public.has_role(v_uid, 'admin') then
    raise exception '僅限管理員操作';
  end if;
  if p_date is null then raise exception '請指定日期'; end if;
  return query
  select x.booking_id, x.booking_type, x.student_id, x.student_name, x.class_name, x.start_time, x.end_time,
         x.location, x.slot_id, x.template_id
  from (
    select b.id as booking_id, b.booking_type, st.id as student_id, st.name as student_name, st.class_name,
           s.start_time, s.end_time, s.location, s.id as slot_id, s.template_id
    from public.practice_bookings b
    join public.practice_slots s on s.id = b.slot_id
    join public.students st on st.id = b.student_id
    where b.status = 'confirmed' and s.slot_date = p_date and s.status <> 'cancelled'
    union all
    -- Fixed weekly bookings: every matching weekday from the day they were booked, unless that day's slot was cancelled.
    select b.id, b.booking_type, st.id, st.name, st.class_name,
           coalesce(s.start_time, t.start_time), coalesce(s.end_time, t.end_time),
           case when s.id is null then t.location else s.location end, s.id, t.id
    from public.practice_bookings b
    join public.practice_slot_templates t on t.id = b.template_id
    join public.students st on st.id = b.student_id
    left join public.practice_slots s on s.template_id = t.id and s.slot_date = p_date
    where b.status = 'confirmed' and t.is_active and t.weekday = extract(dow from p_date)::int
      and (b.booked_at at time zone 'Asia/Taipei')::date <= p_date
      and (s.id is null or s.status <> 'cancelled')
  ) x
  order by x.start_time, x.end_time, x.student_name, x.booking_id;
end $function$;

revoke execute on function public.generate_practice_slots_from_templates(date, date) from public, anon;
grant execute on function public.generate_practice_slots_from_templates(date, date) to authenticated;
revoke execute on function public.book_practice_slot(uuid, uuid) from public, anon;
grant execute on function public.book_practice_slot(uuid, uuid) to authenticated;
revoke execute on function public.book_practice_recurring(uuid, uuid) from public, anon;
grant execute on function public.book_practice_recurring(uuid, uuid) to authenticated;
revoke execute on function public.cancel_practice_booking(uuid, text) from public, anon;
grant execute on function public.cancel_practice_booking(uuid, text) to authenticated;
revoke execute on function public.get_practice_participants(date) from public, anon;
grant execute on function public.get_practice_participants(date) to authenticated;
