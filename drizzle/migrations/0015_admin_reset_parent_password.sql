-- Audit trail of teacher-performed password resets. The new password is never stored here.
-- A row can only be written by admin_reset_parent_password, and the auth guard lets a password change
-- through only when a row for that account was written in the same transaction.
create table public.parent_password_resets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  parent_phone text not null,
  reset_by uuid not null,
  txid bigint not null default txid_current(),
  created_at timestamptz not null default now()
);
create index parent_password_resets_user_idx on public.parent_password_resets (user_id, created_at desc);
revoke all on table public.parent_password_resets from public, anon, authenticated, service_role;
grant select on public.parent_password_resets to authenticated, service_role;
alter table public.parent_password_resets enable row level security;
create policy "Admins read password resets" on public.parent_password_resets
  for select to authenticated
  using ((select public.has_role((select auth.uid()), 'admin'::public.app_role)));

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
  -- The only way through is the teacher's reset, which records itself in this same transaction.
  IF nullif(old.phone, '') IS NOT NULL AND old.phone_confirmed_at IS NOT NULL AND new.encrypted_password IS DISTINCT FROM old.encrypted_password
   AND NOT EXISTS (SELECT 1 FROM public.parent_password_resets r WHERE r.user_id = new.id AND r.txid = txid_current())
  THEN RAISE EXCEPTION '密碼復原須由管理員人工核對身分，請聯絡老師'; END IF;
 END IF;
 RETURN new;
END $$;
REVOKE EXECUTE ON FUNCTION public.guard_parent_auth_identity() FROM public, anon, authenticated;

create or replace function public.admin_reset_parent_password(p_phone text, p_password text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_user uuid;
begin
  if v_uid is null or not public.has_role(v_uid, 'admin') then
    raise exception '僅限管理員操作';
  end if;
  if v_phone ~ '^09[0-9]{8}$' then v_phone := '886' || substr(v_phone, 2); end if;
  if v_phone !~ '^8869[0-9]{8}$' then
    raise exception '請輸入正確的台灣手機號碼';
  end if;
  if p_password is null or char_length(p_password) < 12 or octet_length(p_password) > 72 then
    raise exception '密碼必須為 12 到 72 個字元';
  end if;
  select u.id into v_user from auth.users u
  where regexp_replace(coalesce(u.phone, ''), '^\+', '') = v_phone and u.phone_confirmed_at is not null
  for update;
  if not found then raise exception '找不到這支手機的家長／學員帳號'; end if;

  insert into public.parent_password_resets (user_id, parent_phone, reset_by) values (v_user, v_phone, v_uid);
  update auth.users
    set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf', 10))
    where id = v_user;
  -- Sign the account out everywhere, so only the new password gets back in.
  if to_regclass('auth.sessions') is not null then
    execute 'delete from auth.sessions where user_id = $1' using v_user;
  end if;
end $$;

revoke execute on function public.admin_reset_parent_password(text, text) from public, anon;
grant execute on function public.admin_reset_parent_password(text, text) to authenticated;