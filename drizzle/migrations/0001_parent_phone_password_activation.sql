CREATE TABLE public.parent_account_access (
 user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
 verified_phone text NOT NULL,
 status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
 activated_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 updated_by uuid
);
GRANT SELECT ON public.parent_account_access TO authenticated;
GRANT UPDATE (status, updated_by) ON public.parent_account_access TO authenticated;
GRANT ALL ON public.parent_account_access TO service_role;
REVOKE ALL ON public.parent_account_access FROM anon;
ALTER TABLE public.parent_account_access ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Read own parent access or admin" ON public.parent_account_access FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()) OR (SELECT public.has_role((SELECT auth.uid()), 'admin')));
CREATE POLICY "Admins suspend parent access" ON public.parent_account_access FOR UPDATE TO authenticated USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'))) WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin')));
CREATE TRIGGER parent_account_access_updated BEFORE UPDATE ON public.parent_account_access FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.guard_parent_auth_identity() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_phone text;
BEGIN
 v_phone := nullif(regexp_replace(coalesce(new.phone,''), '^\+', ''), '');
 IF TG_OP = 'INSERT' THEN
  IF v_phone IS NULL THEN RETURN new; END IF;
  IF v_phone !~ '^8869[0-9]{8}$' OR coalesce(new.encrypted_password,'') = '' OR new.phone_confirmed_at IS NOT NULL THEN
   RAISE EXCEPTION '無法啟用帳號，請聯絡老師確認登記資料';
  END IF;
  PERFORM id FROM public.parent_student_links WHERE parent_phone = v_phone ORDER BY id FOR UPDATE;
  IF NOT FOUND OR EXISTS (SELECT 1 FROM public.parent_student_links WHERE parent_phone=v_phone AND parent_user_id IS NOT NULL) THEN
   RAISE EXCEPTION '無法啟用帳號，請聯絡老師確認登記資料';
  END IF;
 ELSE
  IF new.phone IS DISTINCT FROM old.phone THEN
   RAISE EXCEPTION '更換手機號碼須由管理員人工核對身分，請聯絡老師';
  END IF;
  IF nullif(old.phone,'') IS NOT NULL AND old.phone_confirmed_at IS NOT NULL AND new.encrypted_password IS DISTINCT FROM old.encrypted_password THEN
   RAISE EXCEPTION '密碼復原須由管理員人工核對身分，請聯絡老師';
  END IF;
 END IF;
 RETURN new;
END $$;
REVOKE EXECUTE ON FUNCTION public.guard_parent_auth_identity() FROM public,anon,authenticated;
CREATE TRIGGER guard_parent_auth_identity BEFORE INSERT OR UPDATE OF phone,encrypted_password ON auth.users FOR EACH ROW EXECUTE FUNCTION public.guard_parent_auth_identity();

CREATE OR REPLACE FUNCTION public.handle_auth_user_sync() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_phone text;
BEGIN
 v_phone := CASE WHEN new.phone_confirmed_at IS NOT NULL THEN nullif(regexp_replace(coalesce(new.phone,''),'^\+',''),'') END;
 INSERT INTO public.profiles(id,phone) VALUES(new.id,v_phone) ON CONFLICT(id) DO UPDATE SET phone=excluded.phone;
 IF v_phone IS NOT NULL THEN
  INSERT INTO public.parent_account_access(user_id,verified_phone) VALUES(new.id,v_phone) ON CONFLICT(user_id) DO NOTHING;
  PERFORM id FROM public.parent_student_links WHERE parent_phone=v_phone ORDER BY id FOR UPDATE;
  UPDATE public.parent_student_links SET parent_user_id=new.id WHERE parent_phone=v_phone AND parent_user_id IS NULL;
 END IF;
 RETURN new;
END $$;
REVOKE EXECUTE ON FUNCTION public.handle_auth_user_sync() FROM public,anon,authenticated;

CREATE OR REPLACE FUNCTION public.resolve_link_parent() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
 IF new.parent_phone !~ '^8869[0-9]{8}$' THEN RAISE EXCEPTION '請輸入正確的台灣手機號碼'; END IF;
 new.parent_user_id := (SELECT u.id FROM auth.users u JOIN public.parent_account_access a ON a.user_id=u.id WHERE regexp_replace(u.phone,'^\+','')=new.parent_phone AND u.phone_confirmed_at IS NOT NULL AND a.verified_phone=new.parent_phone AND a.status='active');
 RETURN new;
END $$;
REVOKE EXECUTE ON FUNCTION public.resolve_link_parent() FROM public,anon,authenticated;

REVOKE UPDATE ON public.profiles FROM public,anon,authenticated;
REVOKE UPDATE (id,phone,display_name,created_at,updated_at) ON public.profiles FROM public,anon,authenticated;
GRANT UPDATE (display_name) ON public.profiles TO authenticated;
CREATE OR REPLACE FUNCTION public.guard_profile_verified_phone() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_phone text;
BEGIN
 SELECT CASE WHEN phone_confirmed_at IS NOT NULL THEN nullif(regexp_replace(coalesce(phone,''),'^\+',''),'') END INTO v_phone FROM auth.users WHERE id=new.id;
 IF new.phone IS DISTINCT FROM v_phone THEN RAISE EXCEPTION '手機身分只能由驗證流程同步'; END IF;
 RETURN new;
END $$;
REVOKE EXECUTE ON FUNCTION public.guard_profile_verified_phone() FROM public,anon,authenticated;
CREATE TRIGGER guard_profile_verified_phone BEFORE INSERT OR UPDATE OF phone ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.guard_profile_verified_phone();

CREATE OR REPLACE FUNCTION public.parent_password_session() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT EXISTS (SELECT 1 FROM public.parent_account_access a JOIN auth.users u ON u.id=a.user_id WHERE a.user_id=(SELECT auth.uid()) AND a.status='active' AND u.phone_confirmed_at IS NOT NULL AND a.verified_phone=regexp_replace(u.phone,'^\+',''))
 AND EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(auth.jwt()->'amr','[]'::jsonb)) m WHERE m->>'method'='password')
$$;
REVOKE EXECUTE ON FUNCTION public.parent_password_session() FROM public,anon;
GRANT EXECUTE ON FUNCTION public.parent_password_session() TO authenticated,service_role;

ALTER POLICY "Parents read own links, admins read all" ON public.parent_student_links USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')) OR (parent_user_id=(SELECT auth.uid()) AND (SELECT public.parent_password_session())));
ALTER POLICY "Parents read linked students, admins read all" ON public.students USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')) OR ((SELECT public.parent_password_session()) AND id IN (SELECT student_id FROM public.parent_student_links WHERE parent_user_id=(SELECT auth.uid()))));
ALTER POLICY "Parents read own children transactions, admins read all" ON public.class_balance_transactions USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')) OR ((SELECT public.parent_password_session()) AND student_id IN (SELECT student_id FROM public.parent_student_links WHERE parent_user_id=(SELECT auth.uid()))));
ALTER POLICY "Parents read own children bookings, admins read all" ON public.makeup_bookings USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')) OR ((SELECT public.parent_password_session()) AND student_id IN (SELECT student_id FROM public.parent_student_links WHERE parent_user_id=(SELECT auth.uid()))));
ALTER POLICY "Parents read own children attendance, admins read all" ON public.attendance_records USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')) OR ((SELECT public.parent_password_session()) AND student_id IN (SELECT student_id FROM public.parent_student_links WHERE parent_user_id=(SELECT auth.uid()))));
ALTER POLICY "Linked parents and admins read slots" ON public.makeup_slots USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')) OR ((SELECT public.parent_password_session()) AND (SELECT EXISTS(SELECT 1 FROM public.parent_student_links WHERE parent_user_id=(SELECT auth.uid())))));

CREATE OR REPLACE FUNCTION public.check_parent_registration(p_phone text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT p_phone ~ '^\+8869[0-9]{8}$' AND EXISTS(SELECT 1 FROM public.parent_student_links WHERE parent_phone=substring(p_phone FROM 2) AND parent_user_id IS NULL)
 AND NOT EXISTS(SELECT 1 FROM auth.users WHERE regexp_replace(phone,'^\+','')=substring(p_phone FROM 2) AND phone_confirmed_at IS NOT NULL)
$$;
REVOKE EXECUTE ON FUNCTION public.check_parent_registration(text) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.check_parent_registration(text) TO service_role;

CREATE OR REPLACE FUNCTION public.request_makeup_booking(p_slot uuid,p_student uuid,p_note text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_uid uuid:=auth.uid(); v_slot public.makeup_slots%rowtype; v_active integer; v_id uuid;
BEGIN
 IF v_uid IS NULL THEN RAISE EXCEPTION '請先登入'; END IF;
 IF NOT public.has_role(v_uid,'admin') AND NOT public.parent_password_session() THEN RAISE EXCEPTION '請使用手機號碼與密碼登入，或聯絡老師確認帳號'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.parent_student_links WHERE parent_user_id=v_uid AND student_id=p_student) THEN RAISE EXCEPTION '只能為已綁定的孩子預約'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.students WHERE id=p_student AND is_active) THEN RAISE EXCEPTION '此學生目前無法預約，請聯絡老師'; END IF;
 SELECT * INTO v_slot FROM public.makeup_slots WHERE id=p_slot FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION '找不到這個補課時段'; END IF;
 IF v_slot.status<>'open' THEN RAISE EXCEPTION '這個時段目前未開放預約'; END IF;
 IF ((v_slot.slot_date+v_slot.start_time) AT TIME ZONE 'Asia/Taipei')<=now() THEN RAISE EXCEPTION '這個時段已經開始或結束，無法預約'; END IF;
 IF EXISTS(SELECT 1 FROM public.makeup_bookings WHERE slot_id=p_slot AND student_id=p_student AND status IN ('pending','approved','completed','no_show')) THEN RAISE EXCEPTION '這位孩子已經預約過這個時段'; END IF;
 SELECT count(*) INTO v_active FROM public.makeup_bookings WHERE slot_id=p_slot AND status IN ('pending','approved','completed','no_show');
 IF v_active>=v_slot.capacity THEN RAISE EXCEPTION '這個時段名額已滿'; END IF;
 INSERT INTO public.makeup_bookings(slot_id,student_id,requested_by,status,parent_note) VALUES(p_slot,p_student,v_uid,'pending',nullif(btrim(coalesce(p_note,'')),'')) RETURNING id INTO v_id;
 RETURN v_id;
END $$;
CREATE OR REPLACE FUNCTION public.cancel_my_booking(p_booking uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_uid uuid:=auth.uid(); v_booking public.makeup_bookings%rowtype; v_slot public.makeup_slots%rowtype; v_rule integer; v_balance integer; v_deduct integer;
BEGIN
 IF v_uid IS NULL THEN RAISE EXCEPTION '請先登入'; END IF;
 IF NOT public.has_role(v_uid,'admin') AND NOT public.parent_password_session() THEN RAISE EXCEPTION '請使用手機號碼與密碼登入，或聯絡老師確認帳號'; END IF;
 SELECT * INTO v_booking FROM public.makeup_bookings WHERE id=p_booking FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION '找不到這筆預約'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.parent_student_links WHERE parent_user_id=v_uid AND student_id=v_booking.student_id) THEN RAISE EXCEPTION '只能取消自己孩子的預約'; END IF;
 IF v_booking.status NOT IN ('pending','approved') THEN RAISE EXCEPTION '這筆預約目前的狀態無法取消'; END IF;
 SELECT * INTO v_slot FROM public.makeup_slots WHERE id=v_booking.slot_id;
 IF ((v_slot.slot_date+v_slot.start_time) AT TIME ZONE 'Asia/Taipei')<=now() THEN RAISE EXCEPTION '補課時段已開始，請直接聯絡老師'; END IF;
 UPDATE public.makeup_bookings SET status='cancelled' WHERE id=p_booking;
 SELECT cancellation_deduction INTO v_rule FROM public.app_settings WHERE id;
 SELECT balance INTO v_balance FROM public.students WHERE id=v_booking.student_id FOR UPDATE;
 v_deduct:=least(coalesce(v_rule,0),v_balance);
 PERFORM public._post_balance_txn(v_booking.student_id,'cancellation',-v_deduct,v_deduct,'家長取消預約',p_booking,null,v_uid);
END $$;
COMMENT ON FUNCTION public.guard_parent_auth_identity() IS 'Phone account signup requires teacher registration; verified phone/password changes are deliberately blocked pending manual identity recovery. Email teacher accounts are unchanged.';
COMMENT ON TABLE public.parent_account_access IS 'Stable verified parent identity. SMS-only sessions do not authorize student access. Recovery and phone changes require manual identity checks; no self-service recovery grants.';