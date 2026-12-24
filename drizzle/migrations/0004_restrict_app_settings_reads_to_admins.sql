ALTER POLICY "Signed-in users read settings" ON public.app_settings
  TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin'::public.app_role)));
ALTER POLICY "Signed-in users read settings" ON public.app_settings RENAME TO "Admins read settings";