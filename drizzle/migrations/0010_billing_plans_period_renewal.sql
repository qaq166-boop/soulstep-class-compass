create type public.billing_plan as enum ('monthly', 'quarterly');
alter type public.balance_txn_type add value if not exists 'period_renewal';

alter table public.students
  add column plan public.billing_plan not null default 'monthly',
  add column plan_period_start date;

-- Existing students keep their balance: their current month counts as already started.
update public.students
  set plan_period_start = date_trunc('month', (now() at time zone 'Asia/Taipei'))::date
  where plan_period_start is null;

grant insert (plan) on public.students to authenticated;
grant update (plan) on public.students to authenticated;

-- First day of the billing period (calendar month or calendar quarter) that contains p_day.
create function public.plan_period_start(p_plan public.billing_plan, p_day date)
returns date language sql immutable set search_path to 'public' as $$
  select case when p_plan = 'quarterly'
    then date_trunc('quarter', p_day::timestamp)::date
    else date_trunc('month', p_day::timestamp)::date end
$$;

-- A new student, or a student whose plan changes, starts in the period that is current now; the balance is left alone.
create function public.set_student_plan_period()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  if tg_op = 'INSERT' or new.plan is distinct from old.plan then
    new.plan_period_start := public.plan_period_start(new.plan, (now() at time zone 'Asia/Taipei')::date);
  end if;
  return new;
end $$;
create trigger students_set_plan_period before insert or update of plan on public.students
  for each row execute function public.set_student_plan_period();

-- Generation without caller checks; only the checked functions below call it.
create function public._generate_class_sessions(p_student uuid, p_month date)
returns integer language plpgsql security definer set search_path to 'public' as $$
declare
  v_plan public.billing_plan;
  v_first date;
  v_last date;
  v_count integer;
begin
  -- Serialises concurrent generation for the same student.
  select plan into v_plan from public.students where id = p_student and is_active for update;
  if not found then return null; end if;

  if v_plan = 'quarterly' then
    v_first := date_trunc('quarter', p_month::timestamp)::date;
    v_last := (v_first + interval '3 months' - interval '1 day')::date;
    insert into public.class_sessions (student_id, schedule_id, class_date, start_time, end_time, location)
    select p_student, x.id, x.d, x.start_time, x.end_time, x.location
    from (
      select s.id, s.start_time, s.end_time, s.location, g.d::date as d,
        -- One quarterly term is twelve classes: every fixed time is pooled and ranked by date,
        -- counting only dates on or after the fixed time takes effect (a student who joins mid-quarter).
        dense_rank() over (order by g.d) as rn
      from public.student_class_schedules s
      cross join generate_series(v_first::timestamp, v_last::timestamp, interval '1 day') as g(d)
      where s.student_id = p_student and s.is_active and extract(dow from g.d)::int = s.weekday
        and g.d >= s.effective_from and (s.effective_to is null or g.d <= s.effective_to)
    ) x
    where x.rn <= 12
    order by x.d, x.start_time
    on conflict (student_id, class_date) do nothing;
    get diagnostics v_count = row_count;
  else
    v_first := date_trunc('month', p_month::timestamp)::date;
    v_last := (v_first + interval '1 month' - interval '1 day')::date;
    insert into public.class_sessions (student_id, schedule_id, class_date, start_time, end_time, location)
    select p_student, x.id, x.d, x.start_time, x.end_time, x.location
    from (
      select s.id, s.start_time, s.end_time, s.location, s.effective_from, s.effective_to, g.d::date as d,
        -- One monthly term is four classes: every active fixed time is pooled and ranked by date.
        dense_rank() over (order by g.d) as rn
      from public.student_class_schedules s
      cross join generate_series(v_first::timestamp, v_last::timestamp, interval '1 day') as g(d)
      where s.student_id = p_student and s.is_active and extract(dow from g.d)::int = s.weekday
    ) x
    -- Only the first four matching dates of the calendar month count; the fifth and later are skipped.
    where x.rn <= 4 and x.d >= x.effective_from and (x.effective_to is null or x.d <= x.effective_to)
    order by x.d, x.start_time
    on conflict (student_id, class_date) do nothing;
    get diagnostics v_count = row_count;
  end if;
  return v_count;
end $$;
revoke execute on function public._generate_class_sessions(uuid, date) from public, anon, authenticated;

create or replace function public.generate_class_sessions(p_student uuid, p_month date)
returns integer language plpgsql security definer set search_path to 'public' as $$
declare
  v_uid uuid := auth.uid();
  v_admin boolean;
  v_first date := date_trunc('month', p_month)::date;
  v_this_month date := date_trunc('month', (now() at time zone 'Asia/Taipei'))::date;
  v_count integer;
begin
  if v_uid is null then raise exception '請先登入'; end if;
  if p_month is null then raise exception '請指定月份'; end if;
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

  v_count := public._generate_class_sessions(p_student, v_first);
  if v_count is null then
    if v_admin then raise exception '找不到學生，或學生已停用，無法產生課表'; end if;
    return 0;
  end if;
  return v_count;
end $$;

-- Starts the student's new period when one has begun: the balance goes back to the plan's classes
-- (what was left over is dropped), the change is written to the ledger, and the period's classes are generated.
create function public._renew_student_period(p_student uuid, p_actor uuid)
returns boolean language plpgsql security definer set search_path to 'public' as $$
declare
  v_student public.students%rowtype;
  v_start date;
  v_target integer;
begin
  select * into v_student from public.students where id = p_student for update;
  if not found or not v_student.is_active then return false; end if;
  v_start := public.plan_period_start(v_student.plan, (now() at time zone 'Asia/Taipei')::date);
  if v_student.plan_period_start is not null and v_student.plan_period_start >= v_start then
    return false;
  end if;
  v_target := case when v_student.plan = 'quarterly' then 12 else 4 end;
  update public.students set plan_period_start = v_start where id = p_student;
  perform public._post_balance_txn(
    p_student, 'period_renewal', v_target - v_student.balance, 0,
    case when v_student.plan = 'quarterly' then '季費新一季開始：剩餘堂數回到 12 堂' else '月費新一月開始：剩餘堂數回到 4 堂' end,
    null, null, p_actor);
  perform public._generate_class_sessions(p_student, v_start);
  return true;
end $$;
revoke execute on function public._renew_student_period(uuid, uuid) from public, anon, authenticated;

-- Called when a page opens. A teacher renews every active student that is due; a parent or adult student only their own.
create function public.renew_due_periods()
returns integer language plpgsql security definer set search_path to 'public' as $$
declare
  v_uid uuid := auth.uid();
  v_today date := (now() at time zone 'Asia/Taipei')::date;
  v_admin boolean;
  v_id uuid;
  v_count integer := 0;
begin
  if v_uid is null then return 0; end if;
  v_admin := public.has_role(v_uid, 'admin');
  if not v_admin and not public.parent_password_session() then return 0; end if;
  for v_id in
    select s.id from public.students s
    where s.is_active
      and (s.plan_period_start is null or s.plan_period_start < public.plan_period_start(s.plan, v_today))
      and (v_admin or exists (
        select 1 from public.parent_student_links l where l.student_id = s.id and l.parent_user_id = v_uid))
    order by s.id
  loop
    if public._renew_student_period(v_id, v_uid) then v_count := v_count + 1; end if;
  end loop;
  return v_count;
end $$;
revoke execute on function public.renew_due_periods() from public, anon;
grant execute on function public.renew_due_periods() to authenticated, service_role;