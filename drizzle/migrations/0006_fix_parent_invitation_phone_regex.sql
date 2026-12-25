CREATE OR REPLACE FUNCTION public.claim_parent_invitation(p_phone text, p_code_hash text, p_claim_token_hash text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_invitation public.parent_invitation_codes%rowtype;
BEGIN
 IF p_phone !~ '^8869[0-9]{8}$' OR p_code_hash !~ '^[0-9a-f]{64}$' OR p_claim_token_hash !~ '^[0-9a-f]{64}$' THEN RETURN false; END IF;
 SELECT * INTO v_invitation FROM public.parent_invitation_codes WHERE code_hash = p_code_hash FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 IF v_invitation.parent_phone <> p_phone OR v_invitation.revoked_at IS NOT NULL OR v_invitation.used_at IS NOT NULL OR v_invitation.claimed_at IS NOT NULL OR v_invitation.expires_at <= now() THEN RETURN false; END IF;
 IF EXISTS (SELECT 1 FROM auth.users WHERE regexp_replace(coalesce(phone, ''), '^\+', '') = p_phone) THEN RETURN false; END IF;
 PERFORM id FROM public.parent_student_links WHERE parent_phone = p_phone ORDER BY id FOR UPDATE;
 IF NOT FOUND OR EXISTS (SELECT 1 FROM public.parent_student_links WHERE parent_phone = p_phone AND parent_user_id IS NOT NULL) THEN RETURN false; END IF;
 UPDATE public.parent_invitation_codes SET claimed_at = now(), claim_expires_at = now() + interval '15 minutes', claim_token_hash = p_claim_token_hash WHERE id = v_invitation.id;
 RETURN true;
END $$;
REVOKE EXECUTE ON FUNCTION public.claim_parent_invitation(text, text, text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_parent_invitation(text, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.guard_parent_auth_identity() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_phone text; v_claim text; v_invitation uuid;
BEGIN
 v_phone := nullif(regexp_replace(coalesce(new.phone, ''), '^\+', ''), '');
 IF TG_OP = 'INSERT' THEN
  IF v_phone IS NULL THEN RETURN new; END IF;
  IF v_phone !~ '^8869[0-9]{8}$' OR coalesce(new.encrypted_password, '') = '' OR new.phone_confirmed_at IS NOT NULL THEN RAISE EXCEPTION '無法啟用帳號，請聯絡老師確認登記資料'; END IF;
  v_claim := new.raw_app_meta_data ->> 'parent_invitation_claim';
  IF v_claim IS NULL OR v_claim !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION '無法啟用帳號，請聯絡老師確認邀請碼'; END IF;
  SELECT id INTO v_invitation FROM public.parent_invitation_codes WHERE parent_phone = v_phone AND claim_token_hash = v_claim AND claimed_at IS NOT NULL AND claim_expires_at IS NOT NULL AND claim_expires_at > now() AND used_at IS NULL AND revoked_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '無法啟用帳號，請聯絡老師確認邀請碼'; END IF;
  PERFORM id FROM public.parent_student_links WHERE parent_phone = v_phone ORDER BY id FOR UPDATE;
  IF NOT FOUND OR EXISTS (SELECT 1 FROM public.parent_student_links WHERE parent_phone = v_phone AND parent_user_id IS NOT NULL) THEN RAISE EXCEPTION '無法啟用帳號，請聯絡老師確認登記資料'; END IF;
  UPDATE public.parent_invitation_codes SET used_at = now() WHERE id = v_invitation;
 ELSE
  IF new.phone IS DISTINCT FROM old.phone THEN RAISE EXCEPTION '更換手機號碼須由管理員人工核對身分，請聯絡老師'; END IF;
  IF nullif(old.phone, '') IS NOT NULL AND old.phone_confirmed_at IS NOT NULL AND new.encrypted_password IS DISTINCT FROM old.encrypted_password THEN RAISE EXCEPTION '密碼復原須由管理員人工核對身分，請聯絡老師'; END IF;
 END IF;
 RETURN new;
END $$;
REVOKE EXECUTE ON FUNCTION public.guard_parent_auth_identity() FROM public, anon, authenticated;