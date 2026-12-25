create type public.class_session_status as enum
  ('scheduled', 'leave_requested', 'leave_approved', 'attended', 'absent', 'cancelled', 'makeup_completed');

-- ========== student_class_schedules ==========
create table public.student_class_schedules (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete restrict,
  weekday smallint not null,
  start_time time not null,
  end_time time not null,
  location text,
  effective_from date not null default ((now() at time zone 'Asia/Taipei')::date),
  effective_to date,
  is_active boolean not null default true,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint student_class_schedules_weekday_check check (weekday between 0 and 6),
  constraint student_class_schedules_time_check check (end_time > start_time),
  constraint student_class_schedules_range_check check (effective_to is null or effective_to >= effective_from)
);
create index student_class_schedules_student_idx on public.student_class_schedules (student_id, is_active);
grant select, insert, update on public.student_class_schedules to authenticated;
grant all on public.student_class_schedules to service_role;
alter table public.student_class_schedules enable row level security;
create policy "Parents read own children schedules, admins read all" on public.student_class_schedules
  for select to authenticated
  using ((select public.has_role((select auth.uid()), 'admin'::public.app_role))
    or ((select public.parent_password_session()) and student_id in (
      select l.student_id from public.parent_student_links l where l.parent_user_id = (select auth.uid()))));
create policy "Admins create schedules" on public.student_class_schedules
  for insert to authenticated
  with check ((select public.has_role((select auth.uid()), 'admin'::public.app_role)));
create policy "Admins update schedules" on public.student_class_schedules
  for update to authenticated
  using ((select public.has_role((select auth.uid()), 'admin'::public.app_role)))
  with check ((select public.has_role((select auth.uid()), 'admin'::public.app_role)));
create trigger student_class_schedules_set_updated_at before update on public.student_class_schedules
  for each row execute function public.set_updated_at();

-- ========== class_sessions ==========
create table public.class_sessions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete restrict,
  schedule_id uuid references public.student_class_schedules(id) on delete set null,
  class_date date not null,
  start_time time not null,
  end_time time not null,
  location text,
  status public.class_session_status not null default 'scheduled',
  leave_reason text,
  leave_requested_at timestamptz,
  leave_requested_by uuid,
  leave_reviewed_by uuid,
  leave_reviewed_at timestamptz,
  attendance_note text,
  booking_id uuid references public.makeup_bookings(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint class_sessions_time_check check (end_time > start_time),
  constraint class_sessions_student_date_unique unique (student_id, class_date)
);
create index class_sessions_date_idx on public.class_sessions (class_date, start_time);
create index class_sessions_schedule_idx on public.class_sessions (schedule_id);
create index class_sessions_booking_idx on public.class_sessions (booking_id);
-- Writes happen only inside the SECURITY DEFINER functions below.
grant select on public.class_sessions to authenticated;
grant all on public.class_sessions to service_role;
alter table public.class_sessions enable row level security;
create policy "Parents read own children sessions, admins read all" on public.class_sessions
  for select to authenticated
  using ((select public.has_role((select auth.uid()), 'admin'::public.app_role))
    or ((select public.parent_password_session()) and student_id in (
      select l.student_id from public.parent_student_links l where l.parent_user_id = (select auth.uid()))));
create trigger class_sessions_set_updated_at before update on public.class_sessions
  for each row execute function public.set_updated_at();

-- ========== links from existing tables ==========
alter table public.makeup_bookings
  add column makeup_for_session_id uuid references public.class_sessions(id) on delete set null;
create unique index makeup_bookings_session_active_unique on public.makeup_bookings (makeup_for_session_id)
  where makeup_for_session_id is not null and status in ('pending', 'approved', 'completed');

alter table public.class_balance_transactions
  add column session_id uuid references public.class_sessions(id) on delete restrict;
create unique index class_balance_transactions_session_deduction_unique
  on public.class_balance_transactions (session_id)
  where session_id is not null and type = 'regular_deduction';

-- ========== generate a month of sessions ==========
create function public.generate_class_sessions(p_student uuid, p_month date)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_admin boolean;
  v_first date := date_trunc('month', p_month)::date;
  v_last date;
  v_this_month date := date_trunc('month', (now() at time zone 'Asia/Taipei'))::date;
  v_count integer;
begin
  if v_uid is null then raise exception '請先登入'; end if;
  if p_month is null then raise exception '請指定月份'; end if;
  v_last := (v_first + interval '1 month' - interval '1 day')::date;
  v_admin := public.has_role(v_uid, 'admin');
  if not v_admin then
    if not public.parent_password_session()
      or not exists (select 1 from public.parent_student_links where parent_user_id = v_uid and student_id = p_student) then
      raise exception '只能查看已綁定學生的課表';
    end if;
    -- Parents and adult students only trigger the current and near-future months.
    if v_first < v_this_month or v_first > (v_this_month + interval '3 months')::date then
      return 0;
    end if;
  elsif v_first > (v_this_month + interval '12 months')::date then
    raise exception '最多只能預先產生一年內的課表';
  end if;

  -- Serialises concurrent generation for the same student.
  perform 1 from public.students where id = p_student and is_active for update;
  if not found then
    if v_admin then raise exception '找不到學生，或學生已停用，無法產生課表'; end if;
    return 0;
  end if;

  insert into public.class_sessions (student_id, schedule_id, class_date, start_time, end_time, location)
  select p_student, x.id, x.d, x.start_time, x.end_time, x.location
  from (
    select s.id, s.start_time, s.end_time, s.location, s.effective_from, s.effective_to, g.d::date as d,
      row_number() over (partition by s.id order by g.d) as rn
    from public.student_class_schedules s
    cross join generate_series(v_first::timestamp, v_last::timestamp, interval '1 day') as g(d)
    where s.student_id = p_student and s.is_active and extract(dow from g.d)::int = s.weekday
  ) x
  -- Only the first four matching dates of the calendar month count; the fifth is skipped.
  where x.rn <= 4 and x.d >= x.effective_from and (x.effective_to is null or x.d <= x.effective_to)
  order by x.d, x.start_time
  on conflict (student_id, class_date) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke execute on function public.generate_class_sessions(uuid, date) from public, anon;
grant execute on function public.generate_class_sessions(uuid, date) to authenticated;

-- ========== leave ==========
create function public.request_class_leave(p_session uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_session public.class_sessions%rowtype;
  v_start timestamptz;
begin
  if v_uid is null then raise exception '請先登入'; end if;
  if not public.parent_password_session() then
    raise exception '請使用手機號碼與密碼登入，或聯絡老師確認帳號';
  end if;
  select * into v_session from public.class_sessions where id = p_session for update;
  if not found or not exists (
    select 1 from public.parent_student_links where parent_user_id = v_uid and student_id = v_session.student_id) then
    raise exception '找不到這堂課';
  end if;
  if v_session.status in ('leave_requested', 'leave_approved') then
    raise exception '這堂課已經請假';
  end if;
  if v_session.status <> 'scheduled' then
    raise exception '這堂課目前的狀態無法請假';
  end if;
  v_start := (v_session.class_date + v_session.start_time) at time zone 'Asia/Taipei';
  if v_start <= now() then
    raise exception '這堂課已經開始或結束，無法請假';
  end if;
  if v_start - interval '2 hours' <= now() then
    raise exception '已超過請假截止時間（上課前 2 小時），請直接聯絡老師';
  end if;
  update public.class_sessions
    set status = 'leave_approved',
        leave_reason = nullif(btrim(left(coalesce(p_reason, ''), 300)), ''),
        leave_requested_at = now(),
        leave_requested_by = v_uid,
        leave_reviewed_by = null,
        leave_reviewed_at = null
    where id = p_session;
end $$;
revoke execute on function public.request_class_leave(uuid, text) from public, anon;
grant execute on function public.request_class_leave(uuid, text) to authenticated;

create function public.cancel_class_leave(p_session uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_session public.class_sessions%rowtype;
  v_start timestamptz;
begin
  if v_uid is null then raise exception '請先登入'; end if;
  if not public.parent_password_session() then
    raise exception '請使用手機號碼與密碼登入，或聯絡老師確認帳號';
  end if;
  select * into v_session from public.class_sessions where id = p_session for update;
  if not found or not exists (
    select 1 from public.parent_student_links where parent_user_id = v_uid and student_id = v_session.student_id) then
    raise exception '找不到這堂課';
  end if;
  if v_session.status not in ('leave_requested', 'leave_approved') then
    raise exception '這堂課目前沒有請假';
  end if;
  v_start := (v_session.class_date + v_session.start_time) at time zone 'Asia/Taipei';
  if v_start - interval '2 hours' <= now() then
    raise exception '已超過截止時間（上課前 2 小時），無法取消請假，請直接聯絡老師';
  end if;
  if exists (select 1 from public.makeup_bookings
             where makeup_for_session_id = p_session and status in ('pending', 'approved')) then
    raise exception '這堂課已有補課預約，請先取消補課預約';
  end if;
  update public.class_sessions
    set status = 'scheduled', leave_reason = null, leave_requested_at = null, leave_requested_by = null,
        leave_reviewed_by = null, leave_reviewed_at = null
    where id = p_session;
end $$;
revoke execute on function public.cancel_class_leave(uuid) from public, anon;
grant execute on function public.cancel_class_leave(uuid) to authenticated;

-- ========== makeup booking for a specific leave ==========
create function public.request_makeup_booking_for_session(p_slot uuid, p_student uuid, p_note text, p_session uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_session public.class_sessions%rowtype;
  v_id uuid;
begin
  if v_uid is null then raise exception '請先登入'; end if;
  if not exists (select 1 from public.parent_student_links where parent_user_id = v_uid and student_id = p_student) then
    raise exception '只能為已綁定的孩子預約';
  end if;
  select * into v_session from public.class_sessions where id = p_session for update;
  if not found or v_session.student_id <> p_student then
    raise exception '找不到要補的這堂課';
  end if;
  if v_session.status not in ('leave_requested', 'leave_approved') then
    raise exception '只有已請假的課可以指定補課';
  end if;
  if exists (select 1 from public.makeup_bookings
             where makeup_for_session_id = p_session and status in ('pending', 'approved', 'completed')) then
    raise exception '這堂課已經有補課預約';
  end if;
  -- The existing function keeps every booking rule (session type, slot lock, capacity).
  v_id := public.request_makeup_booking(p_slot, p_student, p_note);
  update public.makeup_bookings set makeup_for_session_id = p_session where id = v_id;
  return v_id;
end $$;
revoke execute on function public.request_makeup_booking_for_session(uuid, uuid, text, uuid) from public, anon;
grant execute on function public.request_makeup_booking_for_session(uuid, uuid, text, uuid) to authenticated;

create function public.sync_makeup_session()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.makeup_for_session_id is not null and new.status = 'completed' and old.status is distinct from new.status then
    update public.class_sessions
      set status = 'makeup_completed', booking_id = new.id
      where id = new.makeup_for_session_id and status in ('leave_requested', 'leave_approved');
  end if;
  return new;
end $$;
revoke execute on function public.sync_makeup_session() from public, anon, authenticated;
create trigger makeup_bookings_sync_session after update of status on public.makeup_bookings
  for each row execute function public.sync_makeup_session();

-- ========== teacher: attendance and single-session changes ==========
create function public._post_session_deduction(p_student uuid, p_session uuid, p_note text, p_actor uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_balance integer;
  v_used integer;
  v_id uuid;
begin
  select balance, used_classes into v_balance, v_used from public.students where id = p_student for update;
  if not found then raise exception '找不到學生資料'; end if;
  if v_balance < 1 then
    raise exception '剩餘堂數不足：目前 % 堂，無法扣除 1 堂', v_balance;
  end if;
  update public.students set balance = v_balance - 1, used_classes = v_used + 1 where id = p_student;
  insert into public.class_balance_transactions
    (student_id, type, amount, balance_after, note, session_id, created_by)
  values
    (p_student, 'regular_deduction', -1, v_balance - 1, nullif(btrim(coalesce(p_note, '')), ''), p_session, p_actor)
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public._post_session_deduction(uuid, uuid, text, uuid) from public, anon, authenticated;

create function public.admin_mark_class_attendance(p_session uuid, p_status text, p_note text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_session public.class_sessions%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_today date := (now() at time zone 'Asia/Taipei')::date;
begin
  if v_uid is null or not public.has_role(v_uid, 'admin') then
    raise exception '僅限管理員操作';
  end if;
  select * into v_session from public.class_sessions where id = p_session for update;
  if not found then raise exception '找不到這堂課'; end if;
  if v_session.class_date > v_today then
    raise exception '還沒到上課日，無法點名';
  end if;
  if p_status = 'attended' then
    if v_session.status not in ('scheduled', 'absent') then
      raise exception '這堂課已經點名，或目前的狀態無法點名';
    end if;
    update public.class_sessions set status = 'attended', attendance_note = v_note where id = p_session;
    perform public._post_session_deduction(v_session.student_id, p_session,
      '到課：' || to_char(v_session.class_date, 'YYYY/MM/DD') || coalesce('　' || v_note, ''), v_uid);
  elsif p_status = 'absent' then
    if v_session.status <> 'scheduled' then
      raise exception '這堂課已經點名，或目前的狀態無法點名';
    end if;
    update public.class_sessions set status = 'absent', attendance_note = v_note where id = p_session;
  else
    raise exception '不支援的操作';
  end if;
end $$;
revoke execute on function public.admin_mark_class_attendance(uuid, text, text) from public, anon;
grant execute on function public.admin_mark_class_attendance(uuid, text, text) to authenticated;

create function public.admin_cancel_class_session(p_session uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_session public.class_sessions%rowtype;
begin
  if v_uid is null or not public.has_role(v_uid, 'admin') then
    raise exception '僅限管理員操作';
  end if;
  select * into v_session from public.class_sessions where id = p_session for update;
  if not found then raise exception '找不到這堂課'; end if;
  if v_session.status not in ('scheduled', 'leave_requested', 'leave_approved') then
    raise exception '這堂課目前的狀態無法取消';
  end if;
  update public.class_sessions
    set status = 'cancelled', attendance_note = nullif(btrim(coalesce(p_note, '')), '')
    where id = p_session;
end $$;
revoke execute on function public.admin_cancel_class_session(uuid, text) from public, anon;
grant execute on function public.admin_cancel_class_session(uuid, text) to authenticated;

create function public.admin_restore_class_session(p_session uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_session public.class_sessions%rowtype;
begin
  if v_uid is null or not public.has_role(v_uid, 'admin') then
    raise exception '僅限管理員操作';
  end if;
  select * into v_session from public.class_sessions where id = p_session for update;
  if not found then raise exception '找不到這堂課'; end if;
  if v_session.status not in ('cancelled', 'absent', 'leave_requested', 'leave_approved') then
    raise exception '這堂課目前的狀態無法恢復為排課';
  end if;
  if exists (select 1 from public.makeup_bookings
             where makeup_for_session_id = p_session and status in ('pending', 'approved')) then
    raise exception '這堂課已有補課預約，請先處理補課預約';
  end if;
  update public.class_sessions
    set status = 'scheduled', attendance_note = null, leave_reason = null, leave_requested_at = null,
        leave_requested_by = null, leave_reviewed_by = null, leave_reviewed_at = null
    where id = p_session;
end $$;
revoke execute on function public.admin_restore_class_session(uuid) from public, anon;
grant execute on function public.admin_restore_class_session(uuid) to authenticated;

create function public.admin_reschedule_class_session(p_session uuid, p_start time, p_end time, p_location text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_session public.class_sessions%rowtype;
begin
  if v_uid is null or not public.has_role(v_uid, 'admin') then
    raise exception '僅限管理員操作';
  end if;
  if p_start is null or p_end is null or p_end <= p_start then
    raise exception '結束時間必須晚於開始時間';
  end if;
  select * into v_session from public.class_sessions where id = p_session for update;
  if not found then raise exception '找不到這堂課'; end if;
  if v_session.status not in ('scheduled', 'leave_requested', 'leave_approved') then
    raise exception '這堂課目前的狀態無法調整時間';
  end if;
  update public.class_sessions
    set start_time = p_start, end_time = p_end, location = nullif(btrim(coalesce(p_location, '')), '')
    where id = p_session;
end $$;
revoke execute on function public.admin_reschedule_class_session(uuid, time, time, text) from public, anon;
grant execute on function public.admin_reschedule_class_session(uuid, time, time, text) to authenticated;