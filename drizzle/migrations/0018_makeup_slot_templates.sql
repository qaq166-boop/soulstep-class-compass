-- Weekly recurring makeup slots: the teacher keeps templates, and bookable makeup_slots rows are generated from them.
create table public.makeup_slot_templates (
  id uuid primary key default gen_random_uuid(),
  weekday smallint not null constraint makeup_slot_templates_weekday_check check (weekday between 0 and 6), -- 0 = Sunday, as in student_class_schedules
  start_time time not null,
  end_time time not null,
  capacity integer not null constraint makeup_slot_templates_capacity_check check (capacity between 1 and 200),
  class_name text not null constraint makeup_slot_templates_class_name_check check (class_name in ('入門班', '初階班', '進階班')),
  location text constraint makeup_slot_templates_location_check check (location is null or char_length(location) <= 100),
  is_active boolean not null default true,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint makeup_slot_templates_time_check check (end_time > start_time)
);

-- Writes are granted column by column, like makeup_slots. There is no delete: a template is switched off instead.
grant select on public.makeup_slot_templates to authenticated;
grant insert (weekday, start_time, end_time, capacity, class_name, location, is_active, created_by) on public.makeup_slot_templates to authenticated;
grant update (weekday, start_time, end_time, capacity, class_name, location, is_active) on public.makeup_slot_templates to authenticated;
grant all on public.makeup_slot_templates to service_role;

alter table public.makeup_slot_templates enable row level security;

create policy "Admins read slot templates" on public.makeup_slot_templates for select to authenticated
  using ((select public.has_role((select auth.uid()), 'admin'::public.app_role)));
create policy "Admins create slot templates" on public.makeup_slot_templates for insert to authenticated
  with check ((select public.has_role((select auth.uid()), 'admin'::public.app_role)));
create policy "Admins update slot templates" on public.makeup_slot_templates for update to authenticated
  using ((select public.has_role((select auth.uid()), 'admin'::public.app_role)))
  with check ((select public.has_role((select auth.uid()), 'admin'::public.app_role)));

create trigger makeup_slot_templates_set_updated_at before update on public.makeup_slot_templates
  for each row execute function public.set_updated_at();

-- A generated slot remembers its template. One-off slots keep NULL. Only the generator writes this column.
alter table public.makeup_slots
  add column template_id uuid references public.makeup_slot_templates(id) on delete set null;
comment on column public.makeup_slots.template_id is '產生這個時段的每週範本；NULL 代表老師手動建立的一次性時段';
-- One slot per template and date: this is what makes generation idempotent.
create unique index makeup_slots_template_date_key on public.makeup_slots (template_id, slot_date) where template_id is not null;

create function public.generate_makeup_slots_from_templates(p_from date, p_to date)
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
  if p_to - p_from > 366 then raise exception '一次最多只能產生一年內的補課時段'; end if;

  -- Past dates are skipped. A date that already has a slot from the same template is left as it is,
  -- including one the teacher cancelled, closed or edited.
  insert into public.makeup_slots (template_id, slot_date, start_time, end_time, capacity, class_name, location, status, created_by)
  select t.id, g.d::date, t.start_time, t.end_time, t.capacity, t.class_name, t.location, 'open', v_uid
  from public.makeup_slot_templates t
  cross join generate_series(greatest(p_from, v_today)::timestamp, p_to::timestamp, interval '1 day') as g(d)
  where t.is_active and extract(dow from g.d)::int = t.weekday
  order by g.d, t.start_time, t.id
  on conflict (template_id, slot_date) where template_id is not null do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end $function$;

revoke execute on function public.generate_makeup_slots_from_templates(date, date) from public, anon;
grant execute on function public.generate_makeup_slots_from_templates(date, date) to authenticated;