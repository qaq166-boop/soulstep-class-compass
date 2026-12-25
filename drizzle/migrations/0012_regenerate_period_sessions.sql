CREATE FUNCTION public._sync_class_sessions(p_student uuid, p_day date, p_replace boolean)
RETURNS TABLE(added integer, removed integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
declare
  v_plan public.billing_plan;
  v_first date;
  v_last date;
  v_limit integer;
  v_today date := (now() at time zone 'Asia/Taipei')::date;
  v_removable uuid[];
  v_kept integer;
  v_fill jsonb;
  v_added integer := 0;
  v_removed integer := 0;
begin
  -- Serialises concurrent generation for the same student.
  select plan into v_plan from public.students where id = p_student and is_active for update;
  if not found then return; end if;

  v_first := public.plan_period_start(v_plan, p_day);
  v_last := public.plan_period_end(v_plan, p_day);
  v_limit := case when v_plan = 'quarterly' then 12 else 4 end;

  -- Only untouched future classes may be replaced: still scheduled, after today, and not referenced by a
  -- makeup booking or a balance entry. Everything else in the period is kept and counts towards the limit.
  select coalesce(array_agg(c.id), '{}') into v_removable
  from public.class_sessions c
  where p_replace and c.student_id = p_student and c.class_date between v_first and v_last
    and c.status = 'scheduled' and c.class_date > v_today and c.booking_id is null
    and not exists (select 1 from public.makeup_bookings b where b.makeup_for_session_id = c.id)
    and not exists (select 1 from public.class_balance_transactions t where t.session_id = c.id);

  select count(*) into v_kept
  from public.class_sessions c
  where c.student_id = p_student and c.class_date between v_first and v_last and not (c.id = any(v_removable));

  select coalesce(jsonb_agg(to_jsonb(f) order by f.d), '[]'::jsonb) into v_fill
  from (
    select y.id, y.d, y.start_time, y.end_time, y.location
    from (
      select distinct on (x.d) x.id, x.d, x.start_time, x.end_time, x.location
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
        and not exists (
          select 1 from public.class_sessions c
          where c.student_id = p_student and c.class_date = x.d and not (c.id = any(v_removable)))
      order by x.d, x.start_time, x.id
    ) y
    order by y.d
    limit greatest(v_limit - v_kept, 0)
  ) f;

  -- A replaceable class stays when it is still the class the fixed times call for, which keeps a single-class
  -- time change made by the teacher.
  delete from public.class_sessions c
  where c.id = any(v_removable)
    and not exists (
      select 1 from jsonb_to_recordset(v_fill) as f(id uuid, d date)
      where f.d = c.class_date and f.id = c.schedule_id);
  get diagnostics v_removed = row_count;

  insert into public.class_sessions (student_id, schedule_id, class_date, start_time, end_time, location)
  select p_student, f.id, f.d, f.start_time, f.end_time, f.location
  from jsonb_to_recordset(v_fill) as f(id uuid, d date, start_time time, end_time time, location text)
  order by f.d
  on conflict (student_id, class_date) do nothing;
  get diagnostics v_added = row_count;

  added := v_added;
  removed := v_removed;
  return next;
end $function$;

REVOKE ALL ON FUNCTION public._sync_class_sessions(uuid, date, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._sync_class_sessions(uuid, date, boolean) TO service_role;

-- Additive generation (calendar auto-generation and period renewal): fills what is missing, never removes.
CREATE OR REPLACE FUNCTION public._generate_class_sessions(p_student uuid, p_month date)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
declare
  v_count integer;
begin
  select s.added into v_count from public._sync_class_sessions(p_student, p_month, false) s;
  return v_count;
end $function$;

-- The teacher's "regenerate this period" button.
CREATE FUNCTION public.admin_regenerate_class_sessions(p_student uuid, p_day date)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_today date := (now() at time zone 'Asia/Taipei')::date;
  v_added integer;
  v_removed integer;
begin
  if v_uid is null then raise exception '請先登入'; end if;
  if not public.has_role(v_uid, 'admin') then raise exception '僅限管理員操作'; end if;
  if p_day is null then raise exception '請指定日期'; end if;
  if p_day > (v_today + interval '12 months')::date then
    raise exception '最多只能預先產生一年內的課表';
  end if;
  select s.added, s.removed into v_added, v_removed from public._sync_class_sessions(p_student, p_day, true) s;
  if not found then raise exception '找不到學生，或學生已停用，無法產生課表'; end if;
  return jsonb_build_object('added', v_added, 'removed', v_removed);
end $function$;

REVOKE ALL ON FUNCTION public.admin_regenerate_class_sessions(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_regenerate_class_sessions(uuid, date) TO authenticated, service_role;