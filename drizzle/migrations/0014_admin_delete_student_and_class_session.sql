-- Balance history is never deleted. When the student, booking or class it points at is deleted, only the link is
-- cleared, so the three foreign keys become ON DELETE SET NULL and student_id may be empty.
alter table public.class_balance_transactions alter column student_id drop not null;

alter table public.class_balance_transactions
  drop constraint class_balance_transactions_student_id_fkey,
  add constraint class_balance_transactions_student_id_fkey
    foreign key (student_id) references public.students(id) on delete set null;
alter table public.class_balance_transactions
  drop constraint class_balance_transactions_booking_id_fkey,
  add constraint class_balance_transactions_booking_id_fkey
    foreign key (booking_id) references public.makeup_bookings(id) on delete set null;
alter table public.class_balance_transactions
  drop constraint class_balance_transactions_session_id_fkey,
  add constraint class_balance_transactions_session_id_fkey
    foreign key (session_id) references public.class_sessions(id) on delete set null;

-- The history stays append-only. The single exception is the foreign-key cleanup above: it runs from the
-- database's own referential trigger (trigger depth 2), changes nothing but the link columns, and only clears a
-- link whose target row is already gone.
create or replace function public.prevent_ledger_mutation()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  if tg_op = 'UPDATE' and pg_trigger_depth() > 1
    and (to_jsonb(new) - array['student_id', 'booking_id', 'session_id'])
      = (to_jsonb(old) - array['student_id', 'booking_id', 'session_id'])
    and (new.student_id is not distinct from old.student_id
      or (new.student_id is null and not exists (select 1 from public.students s where s.id = old.student_id)))
    and (new.booking_id is not distinct from old.booking_id
      or (new.booking_id is null and not exists (select 1 from public.makeup_bookings b where b.id = old.booking_id)))
    and (new.session_id is not distinct from old.session_id
      or (new.session_id is null and not exists (select 1 from public.class_sessions c where c.id = old.session_id)))
  then
    return new;
  end if;
  raise exception '堂數異動紀錄不可修改或刪除，請以撤銷／退回方式更正';
end $$;

create or replace function public.admin_delete_student(p_student uuid, p_note text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_phones text[];
begin
  if v_uid is null or not public.has_role(v_uid, 'admin') then
    raise exception '僅限管理員操作';
  end if;
  -- The row lock makes a second, concurrent delete wait and then fail here.
  perform 1 from public.students where id = p_student for update;
  if not found then raise exception '找不到這位學生'; end if;

  select coalesce(array_agg(distinct l.parent_phone), '{}') into v_phones
  from public.parent_student_links l where l.student_id = p_student;

  delete from public.attendance_records a
  where a.student_id = p_student
    or a.booking_id in (select b.id from public.makeup_bookings b where b.student_id = p_student);
  delete from public.makeup_bookings where student_id = p_student;
  delete from public.class_sessions where student_id = p_student;
  delete from public.student_class_schedules where student_id = p_student;
  -- Removes the contact links too (cascade). Balance history stays, with its links cleared.
  delete from public.students where id = p_student;

  -- Accounts are never removed. Only a phone left without any student loses its unused invitation codes.
  update public.parent_invitation_codes c
    set revoked_at = now()
    where c.parent_phone = any(v_phones) and c.used_at is null and c.revoked_at is null
      and not exists (select 1 from public.parent_student_links l where l.parent_phone = c.parent_phone);
end $$;

revoke execute on function public.admin_delete_student(uuid, text) from public, anon;
grant execute on function public.admin_delete_student(uuid, text) to authenticated;

create or replace function public.admin_delete_class_session(p_session uuid, p_note text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_session public.class_sessions%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_reason text;
  v_txn uuid;
begin
  if v_uid is null or not public.has_role(v_uid, 'admin') then
    raise exception '僅限管理員操作';
  end if;
  select * into v_session from public.class_sessions where id = p_session for update;
  if not found then raise exception '找不到這堂課'; end if;
  v_reason := coalesce('課堂已刪除：' || v_note, '課堂已刪除');

  if v_session.status = 'attended' then
    -- Give the attendance deduction back; an entry that was already reversed is skipped.
    for v_txn in
      select t.id from public.class_balance_transactions t
      where t.session_id = p_session and t.type = 'regular_deduction' and t.amount <> 0
        and not exists (select 1 from public.class_balance_transactions r where r.reverses_transaction_id = t.id)
      order by t.created_at, t.id
    loop
      perform public.admin_reverse_transaction(v_txn, v_reason);
    end loop;
  elsif v_session.status = 'makeup_completed' and v_session.booking_id is not null then
    -- Returns the makeup deduction, removes the attendance record and cancels the booking, which is kept.
    perform public.admin_cancel_completed_booking(v_session.booking_id, v_reason);
  end if;

  update public.makeup_bookings
    set status = 'cancelled', reviewed_by = v_uid, reviewed_at = now(), admin_note = v_reason
    where makeup_for_session_id = p_session and status in ('pending', 'approved');

  delete from public.class_sessions where id = p_session;
end $$;

revoke execute on function public.admin_delete_class_session(uuid, text) from public, anon;
grant execute on function public.admin_delete_class_session(uuid, text) to authenticated;