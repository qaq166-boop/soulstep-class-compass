-- A deleted makeup slot keeps its row: bookings that stay (completed, no-show, cancelled) still point at it for their
-- date and time, and the weekly generator must not create the same template date again.
alter table public.makeup_slots add column deleted_at timestamptz;
alter table public.makeup_slots
  add constraint makeup_slots_deleted_is_cancelled check (deleted_at is null or status = 'cancelled');
comment on column public.makeup_slots.deleted_at is
  'Set only by admin_delete_makeup_slot. A deleted slot is hidden from lists and can never be booked or reopened.';
grant select (deleted_at) on public.makeup_slots to authenticated;

create or replace function public.admin_delete_class_schedule(p_schedule uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_student uuid;
  v_today date := (now() at time zone 'Asia/Taipei')::date;
  v_removed integer;
begin
  if v_uid is null or not public.has_role(v_uid, 'admin') then
    raise exception '僅限管理員操作';
  end if;
  select student_id into v_student from public.student_class_schedules where id = p_schedule;
  if not found then raise exception '找不到這筆固定上課時間'; end if;
  -- Same lock order as class generation: the student first, then the fixed time.
  perform 1 from public.students where id = v_student for update;
  perform 1 from public.student_class_schedules where id = p_schedule for update;
  if not found then raise exception '找不到這筆固定上課時間'; end if;

  -- Only untouched future classes go: still scheduled, after today, with no makeup booking and no balance entry.
  delete from public.class_sessions c
  where c.schedule_id = p_schedule and c.status = 'scheduled' and c.class_date > v_today
    and c.booking_id is null and c.attendance_note is null and c.leave_requested_at is null
    and not exists (select 1 from public.makeup_bookings b where b.makeup_for_session_id = c.id)
    and not exists (select 1 from public.class_balance_transactions t where t.session_id = c.id);
  get diagnostics v_removed = row_count;

  -- Classes that stay lose only their link to the fixed time (foreign key ON DELETE SET NULL).
  delete from public.student_class_schedules where id = p_schedule;
  return jsonb_build_object('removed', v_removed);
end $function$;

create or replace function public.admin_delete_makeup_slot(p_slot uuid, p_note text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_cancelled integer;
begin
  if v_uid is null or not public.has_role(v_uid, 'admin') then
    raise exception '僅限管理員操作';
  end if;
  -- The row lock makes a concurrent booking or a second delete wait, then fail its own check.
  perform 1 from public.makeup_slots where id = p_slot and deleted_at is null for update;
  if not found then raise exception '找不到這個補課時段'; end if;

  -- Closed first, so nothing new can be booked. Completed and no-show bookings are left exactly as they are.
  update public.makeup_slots set status = 'cancelled', deleted_at = now() where id = p_slot;
  update public.makeup_bookings
    set status = 'cancelled', reviewed_by = v_uid, reviewed_at = now(),
        admin_note = coalesce('補課時段已刪除：' || v_note, '補課時段已刪除')
    where slot_id = p_slot and status in ('pending', 'approved');
  get diagnostics v_cancelled = row_count;
  return jsonb_build_object('cancelled', v_cancelled);
end $function$;

revoke all on function public.admin_delete_class_schedule(uuid) from public, anon;
revoke all on function public.admin_delete_makeup_slot(uuid, text) from public, anon;
grant execute on function public.admin_delete_class_schedule(uuid) to authenticated, service_role;
grant execute on function public.admin_delete_makeup_slot(uuid, text) to authenticated, service_role;