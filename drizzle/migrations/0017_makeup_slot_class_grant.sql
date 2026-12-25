-- makeup_slots writes are granted column by column, so the new column needs its own grant.
-- The admin-only insert/update policies still decide who may write.
GRANT INSERT (class_name), UPDATE (class_name) ON public.makeup_slots TO authenticated;