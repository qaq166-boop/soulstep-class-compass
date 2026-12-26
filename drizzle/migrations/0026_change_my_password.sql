create or replace function public.change_my_password(old_password text, new_password text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_hash text;
begin
  if v_uid is null then raise exception '請先登入'; end if;
  -- Only the owner of a verified, active account in a password-authenticated session; no admin path.
  if not public.parent_password_session() then
    raise exception '請使用手機號碼與密碼登入後再變更密碼';
  end if;
  if old_password is null or old_password = '' then raise exception '請輸入目前的密碼'; end if;
  if new_password is null or char_length(new_password) < 12 or octet_length(new_password) > 72 then
    raise exception '新密碼必須為 12 到 72 個字元';
  end if;

  select u.encrypted_password into v_hash from auth.users u where u.id = v_uid for update;
  if not found or coalesce(v_hash, '') = '' then raise exception '找不到帳號'; end if;
  if extensions.crypt(old_password, v_hash) <> v_hash then
    raise exception '目前的密碼不正確';
  end if;
  if extensions.crypt(new_password, v_hash) = v_hash then
    raise exception '新密碼不可與目前的密碼相同';
  end if;

  -- The auth guard re-checks auth.uid() = id and parent_password_session() on this update.
  update auth.users
    set encrypted_password = extensions.crypt(new_password, extensions.gen_salt('bf', 10))
    where id = v_uid;
end $$;

revoke execute on function public.change_my_password(text, text) from public, anon;
grant execute on function public.change_my_password(text, text) to authenticated;