CREATE TABLE public.parent_invitation_codes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 parent_phone text NOT NULL CHECK (parent_phone ~ '^8869[0-9]{8}$'),
 code_hash text NOT NULL UNIQUE CHECK (code_hash ~ '^[0-9a-f]{64}$'),
 created_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL DEFAULT (now() + interval '48 hours'),
 claimed_at timestamptz,
 claim_expires_at timestamptz,
 claim_token_hash text CHECK (claim_token_hash IS NULL OR claim_token_hash ~ '^[0-9a-f]{64}$'),
 used_at timestamptz,
 revoked_at timestamptz
);
REVOKE ALL ON public.parent_invitation_codes FROM public, anon, authenticated;
GRANT ALL ON public.parent_invitation_codes TO service_role;
ALTER TABLE public.parent_invitation_codes ENABLE ROW LEVEL SECURITY;
CREATE INDEX parent_invitation_codes_active_phone_idx ON public.parent_invitation_codes(parent_phone) WHERE used_at IS NULL AND revoked_at IS NULL;
COMMENT ON TABLE public.parent_invitation_codes IS 'Teacher-issued single-use parent activation invitations. Hashes only; no plaintext codes. Service-role access only.';

CREATE OR REPLACE FUNCTION public.create_parent_invitation(p_phone text, p_code_hash text, p_created_by uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;
BEGIN
 IF p_created_by IS NULL OR NOT public.has_role(p_created_by, 'admin') THEN RAISE EXCEPTION '僅限管理員操作'; END IF;
 IF p_phone !~ '^8869[0-9]{8}$' OR p_code_hash !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION '邀請碼資料格式不正確'; END IF;
 PERFORM id FROM public.parent_student_links WHERE parent_phone = p_phone ORDER BY id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION '請先登記家長手機'; END IF;
 IF EXISTS (SELECT 1 FROM public.parent_student_links WHERE parent_phone = p_phone AND parent_user_id IS NOT NULL) THEN RAISE EXCEPTION '家長手機已綁定帳號'; END IF;
 IF EXISTS (SELECT 1 FROM auth.users WHERE regexp_replace(coalesce(phone, ''), '^\+', '') = p_phone) THEN RAISE EXCEPTION '家長手機已有帳號'; END IF;
 UPDATE public.parent_invitation_codes SET revoked_at = now() WHERE parent_phone = p_phone AND used_at IS NULL AND revoked_at IS NULL AND expires_at > now();
 INSERT INTO public.parent_invitation_codes(parent_phone, code_hash, created_by, expires_at) VALUES(p_phone, p_code_hash, p_created_by, now() + interval '48 hours') RETURNING id INTO v_id;
 RETURN v_id;
END $$;
REVOKE EXECUTE ON FUNCTION public.create_parent_invitation(text, text, uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_parent_invitation(text, text, uuid) TO service_role;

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
COMMENT ON FUNCTION public.create_parent_invitation(text, text, uuid) IS 'Admin-only service-role RPC. Revokes previous active codes and creates a 48-hour invitation for a pre-registered, unclaimed parent phone.';
COMMENT ON FUNCTION public.claim_parent_invitation(text, text, text) IS 'Service-role RPC. Atomically claims one valid invitation for fifteen minutes; Auth trigger consumes the matching claim hash on account creation.';