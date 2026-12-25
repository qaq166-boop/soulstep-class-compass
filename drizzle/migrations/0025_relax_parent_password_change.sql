-- Relaxes only the password branch of the UPDATE guard: the signed-in owner of the account, on a
-- password-authenticated and active parent session, may change their own password. The phone-change block,
-- the INSERT invitation checks and the teacher reset path are unchanged.
CREATE OR REPLACE FUNCTION public.guard_parent_auth_identity() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_phone text; v_claim text; v_invitation uuid;
BEGIN
 v_phone := nullif(regexp_replace(coalesce(new.phone, ''), '^\+', ''), '');
 IF TG_OP = 'INSERT' THEN
  IF v_phone IS NULL THEN RETURN new; END IF;
  IF v_phone !~ '^8869[0-9]{8}$' OR coalesce(new.encrypted_password, '') = '' OR new.phone_confirmed_at IS NOT NULL THEN RAISE EXCEPTION '無法啟用帳號，請聯絡老師確認登記資料'; END IF;
  v_claim := coalesce(new.raw_app_meta_data ->> 'parent_invitation_claim', new.raw_user_meta_data ->> 'parent_invitation_claim');
  IF v_claim IS NULL OR v_claim !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION '無法啟用帳號：缺少邀請碼認領資訊'; END IF;
  SELECT id INTO v_invitation FROM public.parent_invitation_codes WHERE parent_phone = v_phone AND (claim_token_hash = v_claim OR claim_token_hash = encode(extensions.digest(v_claim, 'sha256'), 'hex')) AND claimed_at IS NOT NULL AND claim_expires_at IS NOT NULL AND claim_expires_at > now() AND used_at IS NULL AND revoked_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '無法啟用帳號：邀請碼認領不符'; END IF;
  PERFORM id FROM public.parent_student_links WHERE parent_phone = v_phone ORDER BY id FOR UPDATE;
  IF NOT FOUND OR EXISTS (SELECT 1 FROM public.parent_student_links WHERE parent_phone = v_phone AND parent_user_id IS NOT NULL) THEN RAISE EXCEPTION '無法啟用帳號，請聯絡老師確認登記資料'; END IF;
  UPDATE public.parent_invitation_codes SET used_at = now() WHERE id = v_invitation;
 ELSE
  IF new.phone IS DISTINCT FROM old.phone THEN RAISE EXCEPTION '更換手機號碼須由管理員人工核對身分，請聯絡老師'; END IF;
  -- Two ways through: the teacher's reset, which records itself in this same transaction, or the account
  -- owner changing their own password on a password-authenticated, active session (never an SMS-only one).
  IF nullif(old.phone, '') IS NOT NULL AND old.phone_confirmed_at IS NOT NULL AND new.encrypted_password IS DISTINCT FROM old.encrypted_password
   AND NOT EXISTS (SELECT 1 FROM public.parent_password_resets r WHERE r.user_id = new.id AND r.txid = txid_current())
   AND NOT coalesce(auth.uid() = new.id AND public.parent_password_session(), false)
  THEN RAISE EXCEPTION '密碼復原須由管理員人工核對身分，請聯絡老師'; END IF;
 END IF;
 RETURN new;
END $$;
REVOKE EXECUTE ON FUNCTION public.guard_parent_auth_identity() FROM public, anon, authenticated;