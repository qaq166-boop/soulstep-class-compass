// @vitest-environment node
import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

// All fixtures live only in embedded in-memory PostgreSQL. Never connects to Lovable Cloud.
let db: PGlite;
const parentA = "10000000-0000-0000-0000-000000000001";
const teacher = "10000000-0000-0000-0000-000000000003";
const beginner = "20000000-0000-0000-0000-000000000001";
const GENERATE = "SELECT public.generate_makeup_slots_from_templates(current_date+$1::int,current_date+$2::int) AS n";

async function claims(id: string | null, method = "password") {
  await db.query("SELECT set_config('request.jwt.claims', $1, true)", [
    JSON.stringify(id ? { sub: id, amr: [{ method }] } : {}),
  ]);
}
/** A template on the weekday that falls the given number of days from today. Written as the signed-in app role. */
async function template(daysAhead: number, className: string, extra: { capacity?: number; location?: string | null; start?: string } = {}) {
  return (
    await db.query<{ id: string }>(
      `INSERT INTO public.makeup_slot_templates(weekday,start_time,end_time,capacity,class_name,location,created_by)
       VALUES(extract(dow from current_date+$1::int)::int,$2,'18:00',$3,$4,$5,$6) RETURNING id`,
      [daysAhead, extra.start ?? "17:00", extra.capacity ?? 3, className, extra.location ?? null, teacher],
    )
  ).rows[0]!.id;
}
/** Generates for the range given in days from today and returns how many slots were created. */
async function generate(fromDays: number, toDays: number) {
  return (await db.query<{ n: number }>(GENERATE, [fromDays, toDays])).rows[0]!.n;
}
async function slots() {
  return (
    await db.query<{ days: number; start: string; capacity: number; class_name: string | null; location: string | null; status: string; booked_count: number; template_id: string | null }>(
      `SELECT slot_date-current_date AS days, to_char(start_time,'HH24:MI') AS start, capacity, class_name, location, status::text, booked_count, template_id
       FROM public.makeup_slots ORDER BY slot_date, start_time`,
    )
  ).rows;
}
/** Runs a call that must be rejected, then puts the transaction back in a usable state. */
async function rejected(sql: string, params: unknown[], message: string) {
  await db.exec("SAVEPOINT expected_error");
  await expect(db.query(sql, params)).rejects.toThrow(message);
  await db.exec("ROLLBACK TO SAVEPOINT expected_error");
}
const INSERT_TEMPLATE =
  "INSERT INTO public.makeup_slot_templates(weekday,start_time,end_time,capacity,class_name) VALUES($1,$2,$3,$4,$5)";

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
  for (const file of readdirSync("drizzle/migrations")
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    await db.exec(readFileSync(`drizzle/migrations/${file}`, "utf8"));
  }
}, 30000);
beforeEach(async () => {
  await db.exec(`BEGIN;
    INSERT INTO auth.users(id,email,encrypted_password) VALUES('${teacher}','teacher@example.invalid','test-hash');
    INSERT INTO public.user_roles(user_id,role) VALUES('${teacher}','admin');
    INSERT INTO public.students(id,name,class_name) VALUES('${beginner}','隔離測試 入門','入門班');
    INSERT INTO public.parent_student_links(student_id,parent_phone) VALUES('${beginner}','886900000001');
    INSERT INTO public.parent_invitation_codes(parent_phone,code_hash,created_by,claimed_at,claim_expires_at,claim_token_hash)
      VALUES('886900000001',repeat('a',64),'${teacher}',now(),now()+interval '15 minutes',repeat('a',64));
    INSERT INTO auth.users(id,phone,encrypted_password,raw_app_meta_data)
      VALUES('${parentA}','886900000001','test-hash',jsonb_build_object('parent_invitation_claim',repeat('a',64)));
    UPDATE auth.users SET phone_confirmed_at=now() WHERE id='${parentA}';`);
  await claims(teacher);
  // Everything below runs as the app's signed-in role, so grants and policies are exercised too.
  await db.exec("SET LOCAL ROLE authenticated");
});
afterEach(async () => {
  await db.exec("ROLLBACK");
});
afterAll(async () => {
  await db.close();
});

describe("每週重複的補課時段範本", () => {
  it("老師可以建立、修改與停用範本，預設為啟用", async () => {
    const id = await template(1, "初階班", { capacity: 4, location: "隔離教室" });
    const changed = await db.query(
      "UPDATE public.makeup_slot_templates SET class_name='進階班', capacity=6, start_time='16:30', location=NULL, is_active=false WHERE id=$1",
      [id],
    );
    expect(changed.affectedRows).toBe(1);
    const row = (await db.query<{ class_name: string; capacity: number; is_active: boolean; created_by: string }>(
      "SELECT class_name, capacity, is_active, created_by FROM public.makeup_slot_templates WHERE id=$1",
      [id],
    )).rows[0]!;
    expect(row).toEqual({ class_name: "進階班", capacity: 6, is_active: false, created_by: teacher });
    const fresh = await template(2, "入門班");
    const active = (await db.query<{ is_active: boolean }>("SELECT is_active FROM public.makeup_slot_templates WHERE id=$1", [fresh])).rows[0]!;
    expect(active.is_active).toBe(true);
  });
  it("範本的欄位檢查：班級必填且只能是三種、結束晚於開始、名額大於 0、星期 0 到 6", async () => {
    for (const name of ["入門班", "初階班", "進階班"]) await db.query(INSERT_TEMPLATE, [5, "17:00", "18:00", 1, name]);
    await db.query(INSERT_TEMPLATE, [0, "09:00", "10:00", 1, "入門班"]);
    await db.query(INSERT_TEMPLATE, [6, "09:00", "10:00", 1, "入門班"]);
    await rejected(INSERT_TEMPLATE, [5, "17:00", "18:00", 1, "入門"], "makeup_slot_templates_class_name_check");
    await rejected(INSERT_TEMPLATE, [5, "17:00", "18:00", 1, null], "class_name");
    await rejected(INSERT_TEMPLATE, [5, "18:00", "18:00", 1, "入門班"], "makeup_slot_templates_time_check");
    await rejected(INSERT_TEMPLATE, [5, "18:00", "17:00", 1, "入門班"], "makeup_slot_templates_time_check");
    await rejected(INSERT_TEMPLATE, [5, "17:00", "18:00", 0, "入門班"], "makeup_slot_templates_capacity_check");
    await rejected(INSERT_TEMPLATE, [7, "17:00", "18:00", 1, "入門班"], "makeup_slot_templates_weekday_check");
    await rejected(INSERT_TEMPLATE, [-1, "17:00", "18:00", 1, "入門班"], "makeup_slot_templates_weekday_check");
  });
  it("範本不能刪除，只能停用", async () => {
    const id = await template(1, "入門班");
    await rejected("DELETE FROM public.makeup_slot_templates WHERE id=$1", [id], "permission denied");
  });
  it("依啟用的範本在區間內產生每週的時段，帶有範本的時間、名額、班級與地點", async () => {
    const a = await template(1, "入門班", { capacity: 3, location: "隔離教室" });
    const b = await template(2, "進階班", { capacity: 5, start: "14:00" });
    expect(await generate(1, 14)).toBe(4);
    const open = { status: "open", booked_count: 0 };
    expect(await slots()).toEqual([
      { days: 1, start: "17:00", capacity: 3, class_name: "入門班", location: "隔離教室", template_id: a, ...open },
      { days: 2, start: "14:00", capacity: 5, class_name: "進階班", location: null, template_id: b, ...open },
      { days: 8, start: "17:00", capacity: 3, class_name: "入門班", location: "隔離教室", template_id: a, ...open },
      { days: 9, start: "14:00", capacity: 5, class_name: "進階班", location: null, template_id: b, ...open },
    ]);
  });
  it("同一個星期幾可以有多個範本，各自產生時段", async () => {
    await template(1, "入門班", { start: "15:00" });
    await template(1, "進階班", { start: "17:00" });
    expect(await generate(1, 7)).toBe(2);
    expect((await slots()).map((s) => [s.days, s.class_name])).toEqual([[1, "入門班"], [1, "進階班"]]);
  });
  it("區間內沒有對應的星期幾時不產生時段", async () => {
    await template(1, "入門班");
    expect(await generate(2, 7)).toBe(0);
    expect(await slots()).toEqual([]);
  });
  it("重複執行同一區間不會產生重複的時段，擴大區間只補新的日期", async () => {
    await template(1, "入門班");
    expect(await generate(1, 14)).toBe(2);
    expect(await generate(1, 14)).toBe(0);
    expect(await generate(1, 21)).toBe(1);
    expect((await slots()).map((s) => s.days)).toEqual([1, 8, 15]);
  });
  it("停用的範本不產生時段，已產生的時段保留；重新啟用後才產生", async () => {
    const id = await template(1, "入門班");
    expect(await generate(1, 7)).toBe(1);
    await db.query("UPDATE public.makeup_slot_templates SET is_active=false WHERE id=$1", [id]);
    expect(await generate(1, 21)).toBe(0);
    expect((await slots()).map((s) => s.days)).toEqual([1]);
    await db.query("UPDATE public.makeup_slot_templates SET is_active=true WHERE id=$1", [id]);
    expect(await generate(1, 21)).toBe(2);
  });
  it("老師取消或改過的已產生時段不會被重新產生或覆寫，一次性時段也不受影響", async () => {
    await db.query("INSERT INTO public.makeup_slots(slot_date,start_time,end_time,capacity,created_by) VALUES(current_date+1,'10:00','11:00',2,$1)", [teacher]);
    await template(1, "入門班", { capacity: 3 });
    expect(await generate(1, 14)).toBe(2);
    await db.exec("UPDATE public.makeup_slots SET status='cancelled' WHERE slot_date=current_date+1 AND template_id IS NOT NULL");
    await db.exec("UPDATE public.makeup_slots SET capacity=9 WHERE slot_date=current_date+8");
    expect(await generate(1, 14)).toBe(0);
    expect((await slots()).map((s) => [s.days, s.start, s.capacity, s.status, s.class_name])).toEqual([
      [1, "10:00", 2, "open", null],
      [1, "17:00", 3, "cancelled", "入門班"],
      [8, "17:00", 9, "open", "入門班"],
    ]);
  });
  it("修改範本只影響之後新產生的時段", async () => {
    const id = await template(1, "入門班", { capacity: 3 });
    await generate(1, 7);
    await db.query("UPDATE public.makeup_slot_templates SET class_name='進階班', capacity=8 WHERE id=$1", [id]);
    await generate(1, 14);
    expect((await slots()).map((s) => [s.days, s.capacity, s.class_name])).toEqual([[1, 3, "入門班"], [8, 8, "進階班"]]);
  });
  it("已經過去的日期不產生時段", async () => {
    for (let day = 0; day < 7; day += 1) await db.query(INSERT_TEMPLATE, [day, "17:00", "18:00", 1, "入門班"]);
    expect(await generate(-14, -1)).toBe(0);
    expect(await slots()).toEqual([]);
  });
  it("起訖日期必填、不可顛倒、一次最多一年", async () => {
    await rejected("SELECT public.generate_makeup_slots_from_templates(NULL,current_date)", [], "請指定起訖日期");
    await rejected("SELECT public.generate_makeup_slots_from_templates(current_date,NULL)", [], "請指定起訖日期");
    await rejected(GENERATE, [5, 4], "結束日期不可早於開始日期");
    await rejected(GENERATE, [1, 400], "一次最多只能產生一年內的補課時段");
  });
  it("家長／學員看不到範本，也不能新增或修改範本", async () => {
    const id = await template(1, "進階班");
    await claims(parentA);
    expect((await db.query("SELECT id FROM public.makeup_slot_templates")).rows).toEqual([]);
    const blocked = await db.query("UPDATE public.makeup_slot_templates SET class_name='入門班', is_active=false WHERE id=$1", [id]);
    expect(blocked.affectedRows).toBe(0);
    await rejected(INSERT_TEMPLATE, [5, "17:00", "18:00", 1, "入門班"], "row-level security");
    await claims(teacher);
    const row = (await db.query<{ class_name: string; is_active: boolean }>("SELECT class_name, is_active FROM public.makeup_slot_templates WHERE id=$1", [id])).rows[0]!;
    expect(row).toEqual({ class_name: "進階班", is_active: true });
  });
  it("未登入的角色完全碰不到範本與產生函式", async () => {
    await template(1, "入門班");
    await claims(null);
    await db.exec("RESET ROLE; SET LOCAL ROLE anon");
    await rejected("SELECT id FROM public.makeup_slot_templates", [], "permission denied");
    await rejected(INSERT_TEMPLATE, [5, "17:00", "18:00", 1, "入門班"], "permission denied");
    await rejected(GENERATE, [1, 7], "permission denied");
  });
  it("非管理員不能呼叫產生函式", async () => {
    await template(1, "入門班");
    await claims(parentA);
    await rejected(GENERATE, [1, 7], "僅限管理員操作");
    await claims(parentA, "otp");
    await rejected(GENERATE, [1, 7], "僅限管理員操作");
    await claims(null);
    await rejected(GENERATE, [1, 7], "僅限管理員操作");
    await claims(teacher);
    expect(await slots()).toEqual([]);
  });
  it("老師也不能手動把一次性時段掛到範本上", async () => {
    const id = await template(1, "入門班");
    await rejected(
      "INSERT INTO public.makeup_slots(slot_date,start_time,end_time,capacity,template_id) VALUES(current_date+1,'10:00','11:00',2,$1)",
      [id],
      "permission denied",
    );
  });
  it("產生的時段受班級檢查，一次性時段仍可預約", async () => {
    await db.query("INSERT INTO public.makeup_slots(slot_date,start_time,end_time,capacity,created_by) VALUES(current_date+3,'10:00','11:00',2,$1)", [teacher]);
    await template(3, "入門班", { start: "15:00" });
    await template(3, "進階班", { start: "17:00" });
    await generate(3, 3);
    const ids = (await db.query<{ id: string; c: string | null }>("SELECT id, class_name AS c FROM public.makeup_slots ORDER BY start_time")).rows;
    expect(ids.map((s) => s.c)).toEqual([null, "入門班", "進階班"]);
    await claims(parentA);
    const BOOK = "SELECT public.request_makeup_booking($1,$2,'')";
    await db.query(BOOK, [ids[0]!.id, beginner]);
    await db.query(BOOK, [ids[1]!.id, beginner]);
    await rejected(BOOK, [ids[2]!.id, beginner], "此補課時段是給進階班的，請選擇符合班級的時段");
    const visible = (await db.query("SELECT id FROM public.makeup_slots")).rows;
    expect(visible).toHaveLength(3);
  });
});
