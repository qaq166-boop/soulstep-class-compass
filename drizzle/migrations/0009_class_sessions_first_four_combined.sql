create or replace function public.generate_class_sessions(p_student uuid, p_month date)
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
      -- One term is four classes a month: every active fixed time is pooled and ranked by date.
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
  return v_count;
end $$;