create or replace function public.admin_cancel_completed_booking(p_booking uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_booking public.makeup_bookings%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_txn uuid;
begin
  if v_uid is null or not public.has_role(v_uid, 'admin') then
    raise exception '僅限管理員操作';
  end if;
  -- The row lock makes a second, concurrent cancellation wait and then fail the status check below.
  select * into v_booking from public.makeup_bookings where id = p_booking for update;
  if not found then raise exception '找不到這筆預約'; end if;
  if v_booking.status <> 'completed' then
    raise exception '只有已完成的補課預約可以取消完成';
  end if;

  -- Give the deducted classes back through the existing reversal, which also refuses a second reversal.
  for v_txn in
    select t.id from public.class_balance_transactions t
    where t.booking_id = p_booking and t.type = 'makeup_completed' and t.amount <> 0
      and not exists (select 1 from public.class_balance_transactions r where r.reverses_transaction_id = t.id)
    order by t.created_at, t.id
  loop
    perform public.admin_reverse_transaction(v_txn, coalesce('取消完成：' || v_note, '取消完成'));
  end loop;

  -- The class this makeup was for goes back to an approved leave, so it can be booked again.
  if v_booking.makeup_for_session_id is not null then
    update public.class_sessions
      set status = 'leave_approved', booking_id = null
      where id = v_booking.makeup_for_session_id and status = 'makeup_completed';
  end if;

  delete from public.attendance_records where booking_id = p_booking;

  update public.makeup_bookings
    set status = 'cancelled', reviewed_by = v_uid, reviewed_at = now(), admin_note = coalesce(v_note, admin_note)
    where id = p_booking;
end $$;

revoke execute on function public.admin_cancel_completed_booking(uuid, text) from public, anon;
grant execute on function public.admin_cancel_completed_booking(uuid, text) to authenticated;