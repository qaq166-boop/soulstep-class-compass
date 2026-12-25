-- The platform's default privileges opened the whole table to anon and authenticated. Writes go back to the listed
-- columns only, so deleted_at, booked_count and template_id are written by SECURITY DEFINER functions alone.
-- Revoking a table privilege also drops the matching column privileges, so they are granted again below.
revoke all on public.makeup_slots from anon, authenticated;
grant select on public.makeup_slots to authenticated;
grant insert (slot_date, start_time, end_time, capacity, location, note, status, class_name, created_by)
  on public.makeup_slots to authenticated;
grant update (slot_date, start_time, end_time, capacity, location, note, status, class_name)
  on public.makeup_slots to authenticated;