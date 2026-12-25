-- A makeup slot may be reserved for one class level. NULL means the slot is open to every class.
-- Same name and type as students.class_name; existing slots stay NULL.
ALTER TABLE public.makeup_slots
  ADD COLUMN class_name text
  CONSTRAINT makeup_slots_class_name_check CHECK (class_name IS NULL OR class_name IN ('入門班', '初階班', '進階班'));

COMMENT ON COLUMN public.makeup_slots.class_name IS '此時段開放的班級（入門班／初階班／進階班）；NULL 代表不限班級';

-- Same body as before, plus the class check. request_makeup_booking_for_session delegates here, so both paths share it.
CREATE OR REPLACE FUNCTION public.request_makeup_booking(p_slot uuid, p_student uuid, p_note text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_uid uuid:=auth.uid(); v_slot public.makeup_slots%rowtype; v_active integer; v_id uuid; v_class text;
BEGIN
 IF v_uid IS NULL THEN RAISE EXCEPTION '請先登入'; END IF;
 IF NOT public.has_role(v_uid,'admin') AND NOT public.parent_password_session() THEN RAISE EXCEPTION '請使用手機號碼與密碼登入，或聯絡老師確認帳號'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.parent_student_links WHERE parent_user_id=v_uid AND student_id=p_student) THEN RAISE EXCEPTION '只能為已綁定的孩子預約'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.students WHERE id=p_student AND is_active) THEN RAISE EXCEPTION '此學生目前無法預約，請聯絡老師'; END IF;
 SELECT * INTO v_slot FROM public.makeup_slots WHERE id=p_slot FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION '找不到這個補課時段'; END IF;
 IF v_slot.status<>'open' THEN RAISE EXCEPTION '這個時段目前未開放預約'; END IF;
 IF ((v_slot.slot_date+v_slot.start_time) AT TIME ZONE 'Asia/Taipei')<=now() THEN RAISE EXCEPTION '這個時段已經開始或結束，無法預約'; END IF;
 -- A slot with a class only takes students of that class; a slot without one takes everyone.
 IF v_slot.class_name IS NOT NULL THEN
  SELECT nullif(btrim(class_name),'') INTO v_class FROM public.students WHERE id=p_student;
  IF v_class IS DISTINCT FROM v_slot.class_name THEN
   RAISE EXCEPTION '此補課時段是給%的，請選擇符合班級的時段', v_slot.class_name;
  END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM public.makeup_bookings WHERE slot_id=p_slot AND student_id=p_student AND status IN ('pending','approved','completed','no_show')) THEN RAISE EXCEPTION '這位孩子已經預約過這個時段'; END IF;
 SELECT count(*) INTO v_active FROM public.makeup_bookings WHERE slot_id=p_slot AND status IN ('pending','approved','completed','no_show');
 IF v_active>=v_slot.capacity THEN RAISE EXCEPTION '這個時段名額已滿'; END IF;
 INSERT INTO public.makeup_bookings(slot_id,student_id,requested_by,status,parent_note) VALUES(p_slot,p_student,v_uid,'pending',nullif(btrim(coalesce(p_note,'')),'')) RETURNING id INTO v_id;
 RETURN v_id;
END $function$;