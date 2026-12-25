-- Billing periods run from the 29th to the 28th of the next month. A period always ends on a 28th and
-- starts the day after the previous 28th, so a February without a 29th hands over on 1 March:
-- periods never overlap and no day is left out. A quarter is three such periods, ending 28 Mar/Jun/Sep/Dec.
create function public.plan_period_end(p_plan public.billing_plan, p_day date)
returns date language sql immutable set search_path to 'public' as $$
  select case when p_plan = 'quarterly'
    then (m.month_start + make_interval(months => (3 - extract(month from m.month_start)::int % 3) % 3))::date + 27
    else m.month_start::date + 27 end
  from (
    select case when extract(day from p_day) <= 28
      then date_trunc('month', p_day::timestamp)
      else date_trunc('month', p_day::timestamp) + interval '1 month' end as month_start
  ) m
$$;

create or replace function public.plan_period_start(p_plan public.billing_plan, p_day date)
returns date language sql immutable set search_path to 'public' as $$
  select (public.plan_period_end(p_plan, p_day)
    - case when p_plan = 'quarterly' then interval '3 months' else interval '1 month' end)::date + 1
$$;

-- Existing students stay in the period they were in (balance and classes untouched); only its start moves
-- to the new definition, so the next renewal happens on the next 29th.
update public.students
  set plan_period_start = public.plan_period_start(plan, plan_period_start)
  where plan_period_start is not null;

-- p_month is any day; the classes of the billing period that contains it are generated.
create or replace function public._generate_class_sessions(p_student uuid, p_month date)
returns integer language plpgsql security definer set search_path to 'public' as $$
declare
  v_plan public.billing_plan;
  v_first date;
  v_last date;
  v_limit integer;
  v_count integer;
begin
  -- Serialises concurrent generation for the same student.
  select plan into v_plan from public.students where id = p_student and is_active for update;
  if not found then return null; end if;

  v_first := public.plan_period_start(v_plan, p_month);
  v_last := public.plan_period_end(v_plan, p_month);
  v_limit := case when v_plan = 'quarterly' then 12 else 4 end;

  insert into public.class_sessions (student_id, schedule_id, class_date, start_time, end_time, location)
  select p_student, x.id, x.d, x.start_time, x.end_time, x.location
  from (
    select s.id, s.start_time, s.end_time, s.location, s.effective_from, s.effective_to, g.d::date as d,
      -- Every fixed time is pooled and ranked by date. A quarterly term counts only dates on or after the
      -- fixed time takes effect; a monthly term counts every matching date of the period, so the fifth is skipped.
      dense_rank() over (order by g.d) as rn
    from public.student_class_schedules s
    cross join generate_series(v_first::timestamp, v_last::timestamp, interval '1 day') as g(d)
    where s.student_id = p_student and s.is_active and extract(dow from g.d)::int = s.weekday
      and (v_plan <> 'quarterly' or (g.d >= s.effective_from and (s.effective_to is null or g.d <= s.effective_to)))
  ) x
  where x.rn <= v_limit and x.d >= x.effective_from and (x.effective_to is null or x.d <= x.effective_to)
  order by x.d, x.start_time
  on conflict (student_id, class_date) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke execute on function public._generate_class_sessions(uuid, date) from public, anon, authenticated;

create or replace function public.generate_class_sessions(p_student uuid, p_month date)
returns integer language plpgsql security definer set search_path to 'public' as $$
declare
  v_uid uuid := auth.uid();
  v_admin boolean;
  v_today date := (now() at time zone 'Asia/Taipei')::date;
  v_plan public.billing_plan;
  v_count integer;
begin
  if v_uid is null then raise exception '請先登入'; end if;
  if p_month is null then raise exception '請指定日期'; end if;
  v_admin := public.has_role(v_uid, 'admin');
  if not v_admin then
    if not public.parent_password_session()
      or not exists (select 1 from public.parent_student_links where parent_user_id = v_uid and student_id = p_student) then
      raise exception '只能查看已綁定學生的課表';
    end if;
    select plan into v_plan from public.students where id = p_student;
    if not found then return 0; end if;
    -- Parents and adult students only trigger the current period and the near future.
    if public.plan_period_start(v_plan, p_month) < public.plan_period_start(v_plan, v_today)
      or p_month > (v_today + interval '4 months')::date then
      return 0;
    end if;
  elsif p_month > (v_today + interval '12 months')::date then
    raise exception '最多只能預先產生一年內的課表';
  end if;

  v_count := public._generate_class_sessions(p_student, p_month);
  if v_count is null then
    if v_admin then raise exception '找不到學生，或學生已停用，無法產生課表'; end if;
    return 0;
  end if;
  return v_count;
end $$;

create or replace function public._renew_student_period(p_student uuid, p_actor uuid)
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
    case when v_student.plan = 'quarterly' then '季費新一季開始：剩餘堂數回到 12 堂' else '月費新一期開始：剩餘堂數回到 4 堂' end,
    null, null, p_actor);
  perform public._generate_class_sessions(p_student, v_start);
  return true;
end $$;
revoke execute on function public._renew_student_period(uuid, uuid) from public, anon, authenticated;