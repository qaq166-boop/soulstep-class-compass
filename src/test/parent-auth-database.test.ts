// @vitest-environment node
import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

// All fixtures live only in embedded in-memory PostgreSQL. Never connects to Lovable Cloud.
let db: PGlite;
const parentA = "10000000-0000-0000-0000-000000000001";
const parentB = "10000000-0000-0000-0000-000000000002";
const teacher = "10000000-0000-0000-0000-000000000003";
const a1 = "20000000-0000-0000-0000-000000000001";
const a2 = "20000000-0000-0000-0000-000000000002";
const b1 = "20000000-0000-0000-0000-000000000003";
const slot = "30000000-0000-0000-0000-000000000001";
async function claims(id: string, method = "password") {
  await db.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: id, amr: [{ method }] })]);
}
async function insertParentAccount(id: string, phone: string, codeHash: string, claimHash: string) {
  await db.query(
    `INSERT INTO public.parent_invitation_codes(parent_phone,code_hash,created_by,claimed_at,claim_expires_at,claim_token_hash)
     VALUES($1,$2,$3,now(),now()+interval '15 minutes',$4)`,
    [phone, codeHash, teacher, claimHash],
  );
  await db.query(
    `INSERT INTO auth.users(id,phone,encrypted_password,raw_app_meta_data)
     VALUES($1,$2,'test-hash',$3::jsonb)`,
    [id, phone, JSON.stringify({ parent_invitation_claim: claimHash })],
  );
}
async function fixtureParents() {
  await db.exec(`INSERT INTO public.students(id,name) VALUES('${a1}','隔離測試 A1'),('${a2}','隔離測試 A2'),('${b1}','隔離測試 B1');
    INSERT INTO public.parent_student_links(student_id,parent_phone) VALUES('${a1}','886900000001'),('${a2}','886900000001'),('${b1}','886900000002');`);
  await insertParentAccount(parentA, "886900000001", "a".repeat(64), "1".repeat(64));
  await insertParentAccount(parentB, "886900000002", "b".repeat(64), "2".repeat(64));
  await db.exec(`UPDATE auth.users SET phone_confirmed_at=now() WHERE id IN ('${parentA}','${parentB}');`);
}
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth; CREATE SCHEMA extensions;
    CREATE FUNCTION extensions.digest(text,text) RETURNS bytea LANGUAGE sql IMMUTABLE AS $$ SELECT NULL::bytea $$;
    CREATE TABLE auth.users(id uuid PRIMARY KEY,phone text UNIQUE,email text,encrypted_password text,phone_confirmed_at timestamptz,raw_app_meta_data jsonb,raw_user_meta_data jsonb);
    CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT (auth.jwt()->>'sub')::uuid $$;
    GRANT USAGE ON SCHEMA public,auth TO anon,authenticated,service_role;
    GRANT EXECUTE ON FUNCTION auth.jwt(),auth.uid() TO anon,authenticated,service_role;`);
  for (const file of readdirSync("drizzle/migrations").filter((name) => name.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(`drizzle/migrations/${file}`, "utf8"));
  }
}, 30000);
beforeEach(async () => {
  await db.exec("BEGIN; UPDATE public.app_settings SET parent_sms_activation_enabled=true WHERE id;");
});
afterEach(async () => { await db.exec("ROLLBACK"); });
afterAll(async () => { await db.close(); });

describe("家長啟用：實際遷移的隔離 PostgreSQL 測試", () => {
  it("一般已登入帳號不能讀取教室設定", async () => {
    await claims(parentA); await db.exec("SET LOCAL ROLE authenticated");
    expect((await db.query("SELECT * FROM public.app_settings")).rows).toHaveLength(0);
  });
  it("匿名不能讀取教室設定", async () => {
    await db.exec("SET LOCAL ROLE anon");
    await expect(db.query("SELECT * FROM public.app_settings")).rejects.toThrow("permission denied for table app_settings");
  });
  it("老師仍能讀取與更新教室設定", async () => {
    await db.exec(`INSERT INTO auth.users(id,email,encrypted_password) VALUES('${teacher}','teacher@example.invalid','test-hash'); INSERT INTO public.user_roles(user_id,role) VALUES('${teacher}','admin');`);
    await claims(teacher); await db.exec("SET LOCAL ROLE authenticated");
    expect((await db.query("SELECT id FROM public.app_settings")).rows).toEqual([{ id: true }]);
    expect((await db.query("UPDATE public.app_settings SET no_show_deduction=2 WHERE id RETURNING no_show_deduction")).rows).toEqual([{ no_show_deduction: 2 }]);
  });
  it("未登記手機直接建立 Auth 帳號也會被拒絕", async () => {
    await expect(db.exec(`INSERT INTO auth.users(id,phone,encrypted_password) VALUES('${parentA}','886900000001','test-hash')`)).rejects.toThrow("無法啟用帳號");
  });
  it("邀請碼註冊不應被簡訊開關擋住，但必須完成一次性認領", async () => {
    await db.exec(
      `UPDATE public.app_settings SET parent_sms_activation_enabled=false WHERE id;
       INSERT INTO auth.users(id,email,encrypted_password) VALUES('${teacher}','teacher@example.invalid','test-hash');
       INSERT INTO public.user_roles(user_id,role) VALUES('${teacher}','admin');
       INSERT INTO public.students(id,name) VALUES('${a1}','隔離測試');
       INSERT INTO public.parent_student_links(student_id,parent_phone) VALUES('${a1}','886900000001');`,
    );
    const codeHash = "d".repeat(64);
    const claimHash = "4".repeat(64);
    await db.query("SELECT public.create_parent_invitation($1,$2,$3)", ["886900000001", codeHash, teacher]);
    expect(
      (await db.query<{ claimed: boolean }>("SELECT public.claim_parent_invitation($1,$2,$3) AS claimed", ["886900000001", codeHash, claimHash])).rows[0]?.claimed,
    ).toBe(true);
    await db.query(
      `INSERT INTO auth.users(id,phone,encrypted_password,raw_app_meta_data) VALUES($1,$2,'test-hash',$3::jsonb)`,
      [parentA, "886900000001", JSON.stringify({ parent_invitation_claim: claimHash })],
    );
    expect(
      (await db.query<{ id: string }>("SELECT id FROM auth.users WHERE phone='886900000001'")).rows,
    ).toEqual([{ id: parentA }]);
    expect(
      (await db.query<{ used: boolean }>("SELECT used_at IS NOT NULL AS used FROM public.parent_invitation_codes WHERE code_hash=$1", [codeHash])).rows[0]?.used,
    ).toBe(true);
  });
  it("邀請碼認領可從 user_metadata 讀取", async () => {
    await db.exec(`INSERT INTO auth.users(id,email,encrypted_password) VALUES('${teacher}','teacher@example.invalid','test-hash');
      INSERT INTO public.user_roles(user_id,role) VALUES('${teacher}','admin');
      INSERT INTO public.students(id,name) VALUES('${a1}','隔離測試');
      INSERT INTO public.parent_student_links(student_id,parent_phone) VALUES('${a1}','886900000001');`);
    const codeHash = "a".repeat(64);
    const claimHash = "b".repeat(64);
    await db.query("SELECT public.create_parent_invitation($1,$2,$3)", ["886900000001", codeHash, teacher]);
    await db.query("SELECT public.claim_parent_invitation($1,$2,$3)", ["886900000001", codeHash, claimHash]);
    await db.query(
      `INSERT INTO auth.users(id,phone,encrypted_password,raw_user_meta_data) VALUES($1,$2,'test-hash',$3::jsonb)`,
      [parentA, "886900000001", JSON.stringify({ parent_invitation_claim: claimHash })],
    );
    await db.query("UPDATE auth.users SET phone_confirmed_at=now() WHERE id=$1", [parentA]);
    const { rows } = await db.query<{ parent_user_id: string | null }>("SELECT parent_user_id FROM public.parent_student_links WHERE parent_phone=$1", ["886900000001"]);
    expect(rows[0]?.parent_user_id).toBe(parentA);
  });
  it("重新產生會撤銷舊邀請碼，舊碼不能認領", async () => {
    await db.exec(`INSERT INTO auth.users(id,email,encrypted_password) VALUES('${teacher}','teacher@example.invalid','test-hash');
      INSERT INTO public.user_roles(user_id,role) VALUES('${teacher}','admin');
      INSERT INTO public.students(id,name) VALUES('${a1}','隔離測試');
      INSERT INTO public.parent_student_links(student_id,parent_phone) VALUES('${a1}','886900000001');`);
    const oldHash = "e".repeat(64);
    const newHash = "f".repeat(64);
    await db.query("SELECT public.create_parent_invitation($1,$2,$3)", ["886900000001", oldHash, teacher]);
    await db.query("SELECT public.create_parent_invitation($1,$2,$3)", ["886900000001", newHash, teacher]);
    expect(
      (await db.query<{ revoked: boolean }>("SELECT revoked_at IS NOT NULL AS revoked FROM public.parent_invitation_codes WHERE code_hash=$1", [oldHash])).rows[0]?.revoked,
    ).toBe(true);
    expect(
      (await db.query<{ claimed: boolean }>("SELECT public.claim_parent_invitation($1,$2,$3) AS claimed", ["886900000001", oldHash, "5".repeat(64)])).rows[0]?.claimed,
    ).toBe(false);
    expect(
      (await db.query<{ claimed: boolean }>("SELECT public.claim_parent_invitation($1,$2,$3) AS claimed", ["886900000001", newHash, "6".repeat(64)])).rows[0]?.claimed,
    ).toBe(true);
  });
  it("非管理員或未登記手機不能產生邀請碼", async () => {
    await db.exec("SAVEPOINT non_admin_invitation");
    await expect(
      db.query("SELECT public.create_parent_invitation($1,$2,$3)", ["886900000001", "7".repeat(64), teacher]),
    ).rejects.toThrow("僅限管理員操作");
    await db.exec("ROLLBACK TO SAVEPOINT non_admin_invitation");
    await db.exec(`INSERT INTO auth.users(id,email,encrypted_password) VALUES('${teacher}','teacher@example.invalid','test-hash');
      INSERT INTO public.user_roles(user_id,role) VALUES('${teacher}','admin');`);
    await expect(
      db.query("SELECT public.create_parent_invitation($1,$2,$3)", ["886900000001", "8".repeat(64), teacher]),
    ).rejects.toThrow("請先登記家長手機");
  });
  it("已登記者驗證前不綁孩子，驗證後可綁多位且不覆寫其他帳號", async () => {
    await db.exec(`INSERT INTO public.students(id,name) VALUES('${a1}','隔離 A1'),('${a2}','隔離 A2'); INSERT INTO public.parent_student_links(student_id,parent_phone) VALUES('${a1}','886900000001'),('${a2}','886900000001');`);
    await insertParentAccount(parentA, "886900000001", "c".repeat(64), "3".repeat(64));
    expect((await db.query("SELECT parent_user_id FROM public.parent_student_links")).rows).toEqual([{ parent_user_id: null }, { parent_user_id: null }]);
    await db.exec(`UPDATE auth.users SET phone_confirmed_at=now() WHERE id='${parentA}'`);
    expect((await db.query("SELECT parent_user_id FROM public.parent_student_links")).rows).toEqual([{ parent_user_id: parentA }, { parent_user_id: parentA }]);
  });
  it("SMS-only session 不能讀孩子；密碼 session 只讀自己孩子", async () => {
    await fixtureParents(); await claims(parentA, "otp"); await db.exec("SET LOCAL ROLE authenticated");
    expect((await db.query("SELECT id FROM public.students")).rows).toHaveLength(0);
    await claims(parentA);
    expect((await db.query("SELECT id FROM public.students ORDER BY id")).rows).toEqual([{ id: a1 }, { id: a2 }]);
  });
  it("匿名不能查允許名單，家長不能更新手機或自行建立連結", async () => {
    await fixtureParents(); await claims(parentA); await db.exec("SET LOCAL ROLE authenticated");
    expect((await db.query<{ allowed: boolean }>("SELECT has_column_privilege(current_user,'public.profiles','phone','UPDATE') AS allowed")).rows[0]?.allowed).toBe(false);
    expect((await db.query<{ allowed: boolean }>("SELECT has_function_privilege('anon','public.check_parent_registration(text)','EXECUTE') AS allowed")).rows[0]?.allowed).toBe(false);
    await expect(db.exec(`INSERT INTO public.parent_student_links(student_id,parent_phone) VALUES('${b1}','886900000001')`)).rejects.toThrow();
  });
  it("已驗證帳號不能只憑 SMS 重設密碼或改手機", async () => {
    await fixtureParents();
    await expect(db.exec(`UPDATE auth.users SET encrypted_password='attacker-hash' WHERE id='${parentA}'`)).rejects.toThrow("人工核對身分");
  });
  it("已驗證手機變更一律要求人工核對", async () => {
    await fixtureParents();
    await expect(db.exec(`UPDATE auth.users SET phone='886900000003' WHERE id='${parentA}'`)).rejects.toThrow("人工核對身分");
  });
  it("已啟用帳號後新增孩子也只信任已驗證 Auth 身分", async () => {
    await fixtureParents();
    await db.exec(`INSERT INTO public.students(id,name) VALUES('20000000-0000-0000-0000-000000000004','隔離 A3'); INSERT INTO public.parent_student_links(student_id,parent_phone) VALUES('20000000-0000-0000-0000-000000000004','886900000001');`);
    expect((await db.query<{ parent_user_id: string }>("SELECT parent_user_id FROM public.parent_student_links WHERE student_id='20000000-0000-0000-0000-000000000004'")).rows[0]?.parent_user_id).toBe(parentA);
  });
  it("暫停帳號後舊 password session 也無法讀孩子", async () => {
    await fixtureParents(); await db.exec(`UPDATE public.parent_account_access SET status='suspended' WHERE user_id='${parentA}'`);
    await claims(parentA); await db.exec("SET LOCAL ROLE authenticated");
    expect((await db.query("SELECT id FROM public.students")).rows).toHaveLength(0);
  });
  it("老師 Email 帳號可建立、變更密碼並保留管理角色", async () => {
    await db.exec(`INSERT INTO auth.users(id,email,encrypted_password) VALUES('${teacher}','teacher@example.invalid','test-hash'); UPDATE auth.users SET encrypted_password='new-test-hash' WHERE id='${teacher}'; INSERT INTO public.user_roles(user_id,role) VALUES('${teacher}','admin');`);
    await claims(teacher); await db.exec("SET LOCAL ROLE authenticated");
    expect((await db.query<{ allowed: boolean }>(`SELECT public.has_role('${teacher}','admin') AS allowed`)).rows[0]?.allowed).toBe(true);
  });
  it("預約與核准不扣堂，完成扣一次並保留 ledger", async () => {
    await fixtureParents();
    await db.exec(`INSERT INTO auth.users(id,email,encrypted_password) VALUES('${teacher}','teacher@example.invalid','hash'); INSERT INTO public.user_roles(user_id,role) VALUES('${teacher}','admin'); INSERT INTO public.makeup_slots(id,slot_date,start_time,end_time,capacity) VALUES('${slot}',current_date+1,'14:00','15:00',1);`);
    await claims(teacher);
    await db.exec(`SELECT public.admin_post_transaction('${a1}','add',5,'隔離測試');`);
    await claims(parentA);
    const booking = (await db.query<{ id: string }>(`SELECT public.request_makeup_booking('${slot}','${a1}','隔離測試') AS id`)).rows[0]!.id;
    expect((await db.query<{ balance: number }>(`SELECT balance FROM public.students WHERE id='${a1}'`)).rows[0]?.balance).toBe(5);
    await claims(teacher); await db.query("SELECT public.admin_review_booking($1,'approve','')", [booking]);
    expect((await db.query<{ balance: number }>(`SELECT balance FROM public.students WHERE id='${a1}'`)).rows[0]?.balance).toBe(5);
    await db.query("SELECT public.admin_complete_booking($1,'')", [booking]);
    expect((await db.query<{ balance: number }>(`SELECT balance FROM public.students WHERE id='${a1}'`)).rows[0]?.balance).toBe(4);
    await expect(db.query("SELECT public.admin_complete_booking($1,'')", [booking])).rejects.toThrow("已核准");
  });
  it("家長直接 RPC 不能替別人孩子預約", async () => {
    await fixtureParents(); await db.exec(`INSERT INTO public.makeup_slots(id,slot_date,start_time,end_time,capacity) VALUES('${slot}',current_date+1,'14:00','15:00',1);`);
    await claims(parentA);
    await expect(db.exec(`SELECT public.request_makeup_booking('${slot}','${b1}','')`)).rejects.toThrow("已綁定");
  });
  it("同時段滿額後不可再次預約其他孩子", async () => {
    await fixtureParents(); await db.exec(`INSERT INTO public.makeup_slots(id,slot_date,start_time,end_time,capacity) VALUES('${slot}',current_date+1,'14:00','15:00',1);`);
    await claims(parentA); await db.exec(`SELECT public.request_makeup_booking('${slot}','${a1}','')`);
    await expect(db.exec(`SELECT public.request_makeup_booking('${slot}','${a2}','')`)).rejects.toThrow("名額已滿");
  });
});
