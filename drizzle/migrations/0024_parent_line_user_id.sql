-- LINE Official Account push notifications: where a parent's LINE user ID lives,
-- and the short codes parents send to the Official Account to bind it.
--
-- A LINE user ID is not visible to anyone in the LINE app, so nobody types one:
-- the parent's home page shows a short code, they send it to the Official
-- Account once, and the webhook (POST /api/line/webhook) stores the sender's
-- user ID on every student linked to that parent. The notifier then reads
-- students.line_user_id when a parent leaves, books or cancels.
--
-- This file is written for Lovable to apply; it is NOT applied by pushing it
-- to GitHub. Until it is applied, the notifier skips sending (the column is
-- missing, so the lookup fails) and the parent home page shows that the
-- binding feature is not ready yet — no parent action breaks.

-- The bound parent's LINE user ID, one per student. A parent with several
-- children has the same ID on each child's row (the webhook writes all of
-- them at once). NULL means not bound yet: no notification is sent.
alter table public.students add column line_user_id text check (line_user_id is null or char_length(line_user_id) <= 100);
comment on column public.students.line_user_id is '已綁定家長的 LINE 使用者 ID（由官方 LINE webhook 寫入，家長不用自己輸入）；NULL 代表尚未綁定，不傳送通知';
grant update (line_user_id) on public.students to authenticated;

-- Short linking codes, one per parent account. The plaintext code is stored
-- (not a hash) so the parent's home page can keep showing the same code until
-- it is used or expires; the table is service-role-only, a code is single-use
-- and expires in 30 days, and binding only discloses class notifications.
create table public.parent_line_link_codes (
  id uuid primary key default gen_random_uuid(),
  parent_user_id uuid not null references public.profiles(id) on delete cascade,
  code text not null unique check (code ~ '^[A-Z0-9]{6}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 days'),
  used_at timestamptz,
  revoked_at timestamptz
);
comment on table public.parent_line_link_codes is '家長綁定 LINE 用的短代碼：家長把代碼傳到官方 LINE，webhook 就把寄件人的 LINE 使用者 ID 寫到該家長所有學生的 line_user_id。僅 service role 可讀寫。';
comment on column public.parent_line_link_codes.code is '六碼代碼（大寫字母與數字，不含易混淆的 0/O/1/I）；明文儲存，僅 service role 可讀';
revoke all on public.parent_line_link_codes from public, anon, authenticated;
grant all on public.parent_line_link_codes to service_role;
alter table public.parent_line_link_codes enable row level security;
create index parent_line_link_codes_active_parent_idx on public.parent_line_link_codes(parent_user_id) where used_at is null and revoked_at is null;
