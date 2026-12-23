ALTER TABLE public.app_settings ADD COLUMN parent_sms_activation_enabled boolean NOT NULL DEFAULT false;
GRANT UPDATE (parent_sms_activation_enabled) ON public.app_settings TO authenticated;
CREATE OR REPLACE FUNCTION public.guard_parent_auth_identity() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_phone text;
BEGIN
 v_phone := nullif(regexp_replace(coalesce(new.phone,''), '^\+', ''), '');
 IF TG_OP = 'INSERT' THEN
  IF v_phone IS NULL THEN RETURN new; END IF;
  IF NOT coalesce((SELECT parent_sms_activation_enabled FROM public.app_settings WHERE id),false) THEN RAISE EXCEPTION '手機驗證服務尚未設定'; END IF;
  IF v_phone !~ '^8869[0-9]{8}$' OR coalesce(new.encrypted_password,'') = '' OR new.phone_confirmed_at IS NOT NULL THEN RAISE EXCEPTION '無法啟用帳號，請聯絡老師確認登記資料'; END IF;
  PERFORM id FROM public.parent_student_links WHERE parent_phone = v_phone ORDER BY id FOR UPDATE;
  IF NOT FOUND OR EXISTS (SELECT 1 FROM public.parent_student_links WHERE parent_phone=v_phone AND parent_user_id IS NOT NULL) THEN RAISE EXCEPTION '無法啟用帳號，請聯絡老師確認登記資料'; END IF;
 ELSE
  IF new.phone IS DISTINCT FROM old.phone THEN RAISE EXCEPTION '更換手機號碼須由管理員人工核對身分，請聯絡老師'; END IF;
  IF nullif(old.phone,'') IS NOT NULL AND old.phone_confirmed_at IS NOT NULL AND new.encrypted_password IS DISTINCT FROM old.encrypted_password THEN RAISE EXCEPTION '密碼復原須由管理員人工核對身分，請聯絡老師'; END IF;
 END IF;
 RETURN new;
END $$;
COMMENT ON COLUMN public.app_settings.parent_sms_activation_enabled IS 'Manual readiness gate, false until the owner configures and tests SMS. This does not configure a provider or assert delivery readiness.';