-- The platform's default privileges gave anon and authenticated the whole table. Keep only the column-level grants.
revoke all on public.makeup_slot_templates from anon, authenticated;
grant select on public.makeup_slot_templates to authenticated;
grant insert (weekday, start_time, end_time, capacity, class_name, location, is_active, created_by) on public.makeup_slot_templates to authenticated;
grant update (weekday, start_time, end_time, capacity, class_name, location, is_active) on public.makeup_slot_templates to authenticated;