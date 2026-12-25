// @vitest-environment node
import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

// All fixtures live only in embedded in-memory PostgreSQL. Never connects to Lovable Cloud.
let db: PGlite;
const parentA = "10000000-0000-0000-0000-000000000001";
const parentB = "10000000-0000-0000-0000-000000000002";
const teacher = "10000000-0000-0000-0000-000000000003";
const beginner = "20000000-0000-0000-0000-000000000001";
const sibling = "20000000-0000-0000-0000-000000000002";
const other = "20000000-0000-0000-0000-000000000003";
const GENERATE = "SELECT public.generate_practice_slots_from_templates(current_date+$1::int,current_date+$2::int) AS n";
const BOOK = "SELECT public.book_practice_slot($1,$2) AS id";
const BOOK_WEEKLY = "SELECT public.book_practice_recurring($1,$2) AS id";
const CANCEL = "SELECT public.cancel_practice_booking($1,$2) AS ok";
const PEOPLE = "SELECT * FROM public.get_practice_participants(current_date+$1::int)";
const INSERT_TEMPLATE =
  "INSERT INTO public.practice_slot_templates(weekday,start_time,end_time,capacity,class_name) VALUES($1,$2,$3,$4,$5)";

async function claims(id: string | null, method = "password") {
  await db.query("SELECT set_config('request.jwt.claims', $1, true)", [
    JSON.stringify(id ? { sub: id, amr: [{ method }] } : {}),
  ]);
}
async function parentAccount(id: string, phone: string, tag: string) {
  await db.query(
    `INSERT INTO public.parent_invitation_codes(parent_phone,code_hash,created_by,claimed_at,claim_expires_at,claim_token_hash)
     VALUES($1,$2,$3,now(),now()+interval '15 minutes',$4)`,
    [phone, tag.repeat(64), teacher, tag.repeat(64)],
  );
  await db.query(
    `INSERT INTO auth.users(id,phone,encrypted_password,raw_app_meta_data) VALUES($1,$2,'test-hash',$3::jsonb)`,
    [id, phone, JSON.stringify({ parent_invitation_claim: tag.repeat(64) })],
  );
  await db.query("UPDATE auth.users SET phone_confirmed_at=now() WHERE id=$1", [id]);
}
/** A template on the weekday that falls the given number of days from today. Written as the teacher. */
async function template(daysAhead: number, className: string | null = null, capacity = 3, location: string | null = null) {
  await claims(teacher);
  return (
    await db.query<{ id: string }>(
      `INSERT INTO public.practice_slot_templates(weekday,start_time,end_time,capacity,class_name,location,created_by)
       VALUES(extract(dow from current_date+$1::int)::int,'17:00','18:00',$2,$3,$4,$5) RETURNING id`,
      [daysAhead, capacity, className, location, teacher],
    )
  ).rows[0]!.id;
}
/** A one-off slot the teacher opens by hand. */
async function oneOffSlot(daysAhead: number, className: string | null = null, capacity = 3) {
  await claims(teacher);
  return (
    await db.query<{ id: string }>(
      `INSERT INTO public.practice_slots(slot_date,start_time,end_time,capacity,class_name,location,created_by)
       VALUES(current_date+$1::int,'10:00','11:00',$2,$3,'隔離教室',$4) RETURNING id`,
      [daysAhead, capacity, className, teacher],
    )
  ).rows[0]!.id;
}
async function generate(fromDays: number, toDays: number) {
  await claims(teacher);
  return (await db.query<{ n: number }>(GENERATE, [fromDays, toDays])).rows[0]!.n;
}
async function slots() {
  return (
    await db.query<{ id: string; days: number; capacity: number; class_name: string | null; status: string; booked_count: number; template_id: string | null }>(
      `SELECT id, slot_date-current_date AS days, capacity, class_name, status::text, booked_count, template_id
       FROM public.practice_slots ORDER BY slot_date, start_time`,
    )
  ).rows;
}
async function call(sql: string, params: unknown[]) {
  return (await db.query<{ id: string }>(sql, params)).rows[0]!.id;
}
async function booking(id: string) {
  return (
    await db.query<{ booking_type: string; status: string; slot_id: string | null; template_id: string | null; cancel_note: string | null; cancelled: boolean }>(
      "SELECT booking_type::text, status::text, slot_id, template_id, cancel_note, cancelled_at IS NOT NULL AS cancelled FROM public.practice_bookings WHERE id=$1",
      [id],
    )
  ).rows[0]!;
}
async function people(daysAhead: number) {
  await claims(teacher);
  return (
    await db.query<{ student_name: string; class_name: string | null; booking_type: string; start: string; end: string; location: string | null }>(
      `SELECT student_name, class_name, booking_type::text, to_char(start_time,'HH24:MI') AS start, to_char(end_time,'HH24:MI') AS "end", location
       FROM public.get_practice_participants(current_date+$1::int)`,
      [daysAhead],
    )
  ).rows;
}
/** Balances and the ledger, which practice must never touch. Read as the teacher, who sees every student. */
async function money() {
  await claims(teacher);
  return (
    await db.query(
      `SELECT (SELECT jsonb_agg(jsonb_build_array(id,balance,used_classes) ORDER BY id) FROM public.students) AS students,
              (SELECT count(*)::int FROM public.class_balance_transactions) AS ledger,
              (SELECT count(*)::int FROM public.makeup_bookings) AS makeups,
              (SELECT count(*)::int FROM public.makeup_slots) AS makeup_slots`,
    )
  ).rows[0];
}
/** Runs a call that must be rejected, then puts the transaction back in a usable state. */
async function rejected(sql: string, params: unknown[], message: string) {
  await db.exec("SAVEPOINT expected_error");
  await expect(db.query(sql, params)).rejects.toThrow(message);
  await db.exec("ROLLBACK TO SAVEPOINT expected_error");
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
    INSERT INTO public.students(id,name,class_name) VALUES('${beginner}','隔離測試 入門','入門班'),('${sibling}','隔離測試 手足','入門班'),('${other}','隔離測試 別家','進階班');
    INSERT INTO public.parent_student_links(student_id,parent_phone) VALUES('${beginner}','886900000001'),('${sibling}','886900000001'),('${other}','886900000002');`);
  await parentAccount(parentA, "886900000001", "a");
  await parentAccount(parentB, "886900000002", "b");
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

describe("練習時段範本", () => {
  it("老師可以新增、修改與停用範本，班級可以留空", async () => {
    const id = await template(1, null, 4, "隔離教室");
    const changed = await db.query("UPDATE public.practice_slot_templates SET class_name='進階班', capacity=6, is_active=false WHERE id=$1", [id]);
    expect(changed.affectedRows).toBe(1);
    const row = (await db.query("SELECT class_name, capacity, is_active, created_by FROM public.practice_slot_templates WHERE id=$1", [id])).rows[0];
    expect(row).toEqual({ class_name: "進階班", capacity: 6, is_active: false, created_by: teacher });
  });
  it("範本的欄位檢查：班級只能是三種或留空、結束晚於開始、名額 1 到 200、星期 0 到 6", async () => {
    for (const name of ["入門班", "初階班", "進階班", null]) await db.query(INSERT_TEMPLATE, [5, "17:00", "18:00", 1, name]);
    await db.query(INSERT_TEMPLATE, [0, "09:00", "10:00", 200, null]);
    await db.query(INSERT_TEMPLATE, [6, "09:00", "10:00", 1, null]);
    await rejected(INSERT_TEMPLATE, [5, "17:00", "18:00", 1, "入門"], "practice_slot_templates_class_name_check");
    await rejected(INSERT_TEMPLATE, [5, "18:00", "18:00", 1, null], "practice_slot_templates_time_check");
    await rejected(INSERT_TEMPLATE, [5, "17:00", "18:00", 0, null], "practice_slot_templates_capacity_check");
    await rejected(INSERT_TEMPLATE, [5, "17:00", "18:00", 201, null], "practice_slot_templates_capacity_check");
    await rejected(INSERT_TEMPLATE, [7, "17:00", "18:00", 1, null], "practice_slot_templates_weekday_check");
  });
  it("範本不能刪除，只能停用", async () => {
    const id = await template(1);
    await rejected("DELETE FROM public.practice_slot_templates WHERE id=$1", [id], "permission denied");
  });
  it("家長／學員看得到範本，但不能新增、修改或停用", async () => {
    const id = await template(1, "進階班");
    await claims(parentA);
    expect((await db.query("SELECT id FROM public.practice_slot_templates")).rows).toHaveLength(1);
    const blocked = await db.query("UPDATE public.practice_slot_templates SET is_active=false, capacity=99 WHERE id=$1", [id]);
    expect(blocked.affectedRows).toBe(0);
    await rejected(INSERT_TEMPLATE, [5, "17:00", "18:00", 1, null], "row-level security");
    await claims(teacher);
    expect((await db.query("SELECT is_active, capacity FROM public.practice_slot_templates WHERE id=$1", [id])).rows[0]).toEqual({ is_active: true, capacity: 3 });
  });
  it("非密碼登入的家長帳號看不到範本、時段與預約", async () => {
    await template(1);
    await generate(1, 7);
    await claims(parentA, "otp");
    for (const table of ["practice_slot_templates", "practice_slots", "practice_bookings"]) {
      expect((await db.query(`SELECT id FROM public.${table}`)).rows).toEqual([]);
    }
  });
  it("未登入的角色完全碰不到練習的資料表與函式", async () => {
    const id = await template(1);
    await generate(1, 7);
    const slot = (await slots())[0]!.id;
    await claims(null);
    await db.exec("RESET ROLE; SET LOCAL ROLE anon");
    for (const table of ["practice_slot_templates", "practice_slots", "practice_bookings"]) {
      await rejected(`SELECT id FROM public.${table}`, [], "permission denied");
    }
    await rejected(GENERATE, [1, 7], "permission denied");
    await rejected(BOOK, [slot, beginner], "permission denied");
    await rejected(BOOK_WEEKLY, [id, beginner], "permission denied");
    await rejected(CANCEL, [id, ""], "permission denied");
    await rejected(PEOPLE, [1], "permission denied");
  });
});

describe("練習時段的產生", () => {
  it("依啟用的範本產生時段，重複執行不會重複，擴大區間只補新的日期", async () => {
    const a = await template(1, "入門班", 3, "隔離教室");
    await template(2, null, 5);
    expect(await generate(1, 14)).toBe(4);
    expect(await generate(1, 14)).toBe(0);
    expect(await generate(1, 21)).toBe(2);
    const rows = await slots();
    expect(rows.map((s) => s.days)).toEqual([1, 2, 8, 9, 15, 16]);
    expect(rows[0]).toMatchObject({ capacity: 3, class_name: "入門班", status: "open", booked_count: 0, template_id: a });
    expect(rows[1]).toMatchObject({ capacity: 5, class_name: null, status: "open", booked_count: 0 });
  });
  it("已經過去的日期不產生時段，停用的範本也不產生", async () => {
    for (let day = 0; day < 7; day += 1) await db.query(INSERT_TEMPLATE, [day, "17:00", "18:00", 1, null]);
    expect(await generate(-14, -1)).toBe(0);
    await db.exec("UPDATE public.practice_slot_templates SET is_active=false");
    expect(await generate(1, 14)).toBe(0);
    expect(await slots()).toEqual([]);
  });
  it("老師取消或改過的時段不會被重新產生或覆寫，修改範本只影響之後產生的時段", async () => {
    const id = await template(1, "入門班", 3);
    expect(await generate(1, 14)).toBe(2);
    await db.exec("UPDATE public.practice_slots SET status='cancelled' WHERE slot_date=current_date+1");
    await db.exec("UPDATE public.practice_slots SET capacity=9 WHERE slot_date=current_date+8");
    await db.query("UPDATE public.practice_slot_templates SET class_name=NULL, capacity=8 WHERE id=$1", [id]);
    expect(await generate(1, 21)).toBe(1);
    expect((await slots()).map((s) => [s.days, s.capacity, s.status, s.class_name])).toEqual([
      [1, 3, "cancelled", "入門班"],
      [8, 9, "open", "入門班"],
      [15, 8, "open", null],
    ]);
  });
  it("起訖日期必填、不可顛倒、一次最多一年；非管理員不能產生", async () => {
    await template(1);
    await rejected("SELECT public.generate_practice_slots_from_templates(NULL,current_date)", [], "請指定起訖日期");
    await rejected(GENERATE, [5, 4], "結束日期不可早於開始日期");
    await rejected(GENERATE, [1, 400], "一次最多只能產生一年內的練習時段");
    await claims(parentA);
    await rejected(GENERATE, [1, 7], "僅限管理員操作");
    await claims(teacher);
    expect(await slots()).toEqual([]);
  });
  it("老師可以手動開單次時段，但不能掛到範本上，也不能直接改已預約人數", async () => {
    const id = await template(1);
    const slot = await oneOffSlot(2);
    await rejected(
      "INSERT INTO public.practice_slots(slot_date,start_time,end_time,capacity,template_id) VALUES(current_date+1,'10:00','11:00',2,$1)",
      [id],
      "permission denied",
    );
    await rejected("UPDATE public.practice_slots SET booked_count=0 WHERE id=$1", [slot], "permission denied");
    await rejected("DELETE FROM public.practice_slots WHERE id=$1", [slot], "permission denied");
    await claims(parentA);
    expect((await db.query("SELECT id FROM public.practice_slots")).rows).toHaveLength(1);
    expect((await db.query("UPDATE public.practice_slots SET status='cancelled' WHERE id=$1", [slot])).affectedRows).toBe(0);
    await rejected("INSERT INTO public.practice_slots(slot_date,start_time,end_time,capacity) VALUES(current_date+1,'10:00','11:00',2)", [], "row-level security");
  });
});

describe("單次練習預約", () => {
  it("預約後直接確認，不扣堂、不動帳本與補課資料", async () => {
    const slot = await oneOffSlot(2);
    const before = await money();
    await claims(parentA);
    const id = await call(BOOK, [slot, beginner]);
    expect(await booking(id)).toEqual({ booking_type: "one_off", status: "confirmed", slot_id: slot, template_id: null, cancel_note: null, cancelled: false });
    expect((await slots())[0]).toMatchObject({ booked_count: 1, status: "open" });
    expect(await money()).toEqual(before);
  });
  it("沒有剩餘堂數也可以預約，次數不限", async () => {
    const first = await oneOffSlot(2);
    const second = await oneOffSlot(3);
    const third = await oneOffSlot(4);
    await claims(parentA);
    for (const slot of [first, second, third]) await call(BOOK, [slot, beginner]);
    expect((await db.query("SELECT id FROM public.practice_bookings")).rows).toHaveLength(3);
    expect((await db.query<{ balance: number }>("SELECT balance FROM public.students WHERE id=$1", [beginner])).rows[0]!.balance).toBe(0);
  });
  it("額滿時拒絕，時段顯示為額滿", async () => {
    const slot = await oneOffSlot(2, null, 2);
    await claims(parentA);
    await call(BOOK, [slot, beginner]);
    await call(BOOK, [slot, sibling]);
    expect((await slots())[0]).toMatchObject({ booked_count: 2, status: "full" });
    await claims(parentB);
    await rejected(BOOK, [slot, other], "這個練習時段名額已滿");
  });
  it("固定時段預約也佔單次時段的名額", async () => {
    const id = await template(1, null, 2);
    await claims(parentA);
    await call(BOOK_WEEKLY, [id, beginner]);
    await generate(1, 7);
    const slot = (await slots())[0]!;
    expect(slot).toMatchObject({ booked_count: 1, status: "open" });
    await claims(parentA);
    await call(BOOK, [slot.id, sibling]);
    expect((await slots())[0]).toMatchObject({ booked_count: 2, status: "full" });
    await claims(parentB);
    await rejected(BOOK, [slot.id, other], "這個練習時段名額已滿");
  });
  it("班級不符時拒絕，未指定班級的時段不限", async () => {
    const advanced = await oneOffSlot(2, "進階班");
    const open = await oneOffSlot(3);
    await claims(parentA);
    await rejected(BOOK, [advanced, beginner], "此練習時段是給進階班的，請選擇符合班級的時段");
    await call(BOOK, [open, beginner]);
    await claims(parentB);
    await call(BOOK, [advanced, other]);
    await call(BOOK, [open, other]);
  });
  it("只能幫自己的孩子預約，同一時段不能重複預約，已取消或已開始的時段不能預約", async () => {
    const slot = await oneOffSlot(2);
    const cancelled = await oneOffSlot(3);
    const past = await oneOffSlot(-1);
    await db.query("UPDATE public.practice_slots SET status='cancelled' WHERE id=$1", [cancelled]);
    await claims(parentA);
    await rejected(BOOK, [slot, other], "只能為已綁定的孩子預約");
    await call(BOOK, [slot, beginner]);
    await rejected(BOOK, [slot, beginner], "這位孩子已經預約過這個練習時段");
    await rejected(BOOK, [cancelled, beginner], "這個練習時段已取消");
    await rejected(BOOK, [past, beginner], "這個練習時段已經開始或結束，無法預約");
    await rejected(BOOK, [beginner, beginner], "找不到這個練習時段");
    await claims(parentA, "otp");
    await rejected(BOOK, [slot, sibling], "請使用手機號碼與密碼登入");
    await claims(null);
    await rejected(BOOK, [slot, sibling], "請先登入");
  });
  it("家長只看得到自己孩子的預約，也不能直接寫入預約", async () => {
    const slot = await oneOffSlot(2);
    await claims(parentA);
    const mine = await call(BOOK, [slot, beginner]);
    await claims(parentB);
    await call(BOOK, [slot, other]);
    expect((await db.query("SELECT id FROM public.practice_bookings")).rows).toHaveLength(1);
    await rejected("UPDATE public.practice_bookings SET status='cancelled' WHERE id=$1", [mine], "permission denied");
    await rejected("INSERT INTO public.practice_bookings(booking_type,slot_id,student_id) VALUES('one_off',$1,$2)", [slot, other], "permission denied");
    await rejected("DELETE FROM public.practice_bookings WHERE id=$1", [mine], "permission denied");
    await claims(teacher);
    expect((await db.query("SELECT id FROM public.practice_bookings")).rows).toHaveLength(2);
  });
});

describe("固定時段練習預約", () => {
  it("預約後直接確認、無限期，不扣堂、不動帳本", async () => {
    const id = await template(1);
    const before = await money();
    await claims(parentA);
    const bookingId = await call(BOOK_WEEKLY, [id, beginner]);
    expect(await booking(bookingId)).toEqual({ booking_type: "recurring", status: "confirmed", slot_id: null, template_id: id, cancel_note: null, cancelled: false });
    expect(await money()).toEqual(before);
    expect((await people(1)).map((p) => p.booking_type)).toEqual(["recurring"]);
    expect(await people(8)).toHaveLength(1);
    expect(await people(1 + 7 * 52)).toHaveLength(1);
    expect(await people(2)).toEqual([]);
  });
  it("每週固定佔一個名額，額滿時拒絕", async () => {
    const id = await template(1, null, 2);
    await generate(1, 7);
    await claims(parentA);
    await call(BOOK_WEEKLY, [id, beginner]);
    await call(BOOK_WEEKLY, [id, sibling]);
    expect((await slots())[0]).toMatchObject({ booked_count: 2, status: "full" });
    await claims(parentB);
    await rejected(BOOK_WEEKLY, [id, other], "這個固定練習時段名額已滿");
  });
  it("同一位學生不能重複固定預約同一個範本，取消後可以再預約", async () => {
    const id = await template(1);
    await claims(parentA);
    const first = await call(BOOK_WEEKLY, [id, beginner]);
    await rejected(BOOK_WEEKLY, [id, beginner], "這位孩子已經固定預約這個練習時段");
    await db.query(CANCEL, [first, ""]);
    await call(BOOK_WEEKLY, [id, beginner]);
    expect((await db.query("SELECT id FROM public.practice_bookings WHERE status='confirmed'")).rows).toHaveLength(1);
  });
  it("班級不符、範本停用或不存在、不是自己的孩子時拒絕", async () => {
    const advanced = await template(1, "進階班");
    const off = await template(2);
    await db.query("UPDATE public.practice_slot_templates SET is_active=false WHERE id=$1", [off]);
    await claims(parentA);
    await rejected(BOOK_WEEKLY, [advanced, beginner], "此練習時段是給進階班的，請選擇符合班級的時段");
    await rejected(BOOK_WEEKLY, [off, beginner], "這個固定練習時段已停用");
    await rejected(BOOK_WEEKLY, [beginner, beginner], "找不到這個固定練習時段");
    await rejected(BOOK_WEEKLY, [advanced, other], "只能為已綁定的孩子預約");
    await claims(parentB);
    await call(BOOK_WEEKLY, [advanced, other]);
  });
  it("已有單次預約的學生改成固定預約時，同範本的單次預約併入固定預約，不重複計算", async () => {
    const id = await template(1, null, 2);
    await generate(1, 7);
    const slot = (await slots())[0]!.id;
    await claims(parentA);
    const single = await call(BOOK, [slot, beginner]);
    await call(BOOK_WEEKLY, [id, beginner]);
    expect(await booking(single)).toMatchObject({ status: "cancelled", cancel_note: "已改為固定時段預約" });
    expect((await slots())[0]).toMatchObject({ booked_count: 1, status: "open" });
    await rejected(BOOK, [slot, beginner], "這位孩子已經固定預約這個練習時段");
    expect(await people(1)).toHaveLength(1);
  });
});

describe("取消練習預約", () => {
  it("家長只能取消自己孩子的預約，老師可以取消任何一筆", async () => {
    const slot = await oneOffSlot(2);
    await claims(parentA);
    const mine = await call(BOOK, [slot, beginner]);
    const second = await call(BOOK, [slot, sibling]);
    await claims(parentB);
    await rejected(CANCEL, [mine, ""], "找不到這筆練習預約");
    await claims(parentA, "otp");
    await rejected(CANCEL, [mine, ""], "請使用手機號碼與密碼登入");
    await claims(null);
    await rejected(CANCEL, [mine, ""], "請先登入");
    await claims(parentA);
    expect((await db.query<{ ok: boolean }>(CANCEL, [mine, " 臨時有事 "])).rows[0]!.ok).toBe(true);
    expect(await booking(mine)).toMatchObject({ status: "cancelled", cancel_note: "臨時有事", cancelled: true });
    await claims(teacher);
    await db.query(CANCEL, [second, "教室整修"]);
    expect(await booking(second)).toMatchObject({ status: "cancelled", cancel_note: "教室整修" });
  });
  it("已取消的不能再取消，不存在的預約報錯", async () => {
    const slot = await oneOffSlot(2);
    await claims(parentA);
    const id = await call(BOOK, [slot, beginner]);
    await db.query(CANCEL, [id, null]);
    await rejected(CANCEL, [id, ""], "這筆練習預約已經取消");
    await rejected(CANCEL, [slot, ""], "找不到這筆練習預約");
  });
  it("單次預約取消後名額釋出，別人可以預約，不動堂數與帳本", async () => {
    const slot = await oneOffSlot(2, null, 1);
    const before = await money();
    await claims(parentA);
    const id = await call(BOOK, [slot, beginner]);
    expect((await slots())[0]).toMatchObject({ booked_count: 1, status: "full" });
    await claims(parentB);
    await rejected(BOOK, [slot, other], "這個練習時段名額已滿");
    await claims(parentA);
    await db.query(CANCEL, [id, ""]);
    expect((await slots())[0]).toMatchObject({ booked_count: 0, status: "open" });
    await claims(parentB);
    await call(BOOK, [slot, other]);
    expect(await money()).toEqual(before);
  });
  it("固定預約取消後之後每週都不再算他，名額釋出，也不再出現在每日人員", async () => {
    const id = await template(1, null, 1);
    await generate(1, 14);
    await claims(parentA);
    const weekly = await call(BOOK_WEEKLY, [id, beginner]);
    expect((await slots()).map((s) => [s.booked_count, s.status])).toEqual([[1, "full"], [1, "full"]]);
    expect(await people(1)).toHaveLength(1);
    await claims(parentA);
    await db.query(CANCEL, [weekly, ""]);
    expect((await slots()).map((s) => [s.booked_count, s.status])).toEqual([[0, "open"], [0, "open"]]);
    expect(await people(1)).toEqual([]);
    expect(await people(8)).toEqual([]);
    await claims(parentB);
    await call(BOOK_WEEKLY, [id, other]);
  });
  it("老師取消的時段不會因為預約變動而重新開放", async () => {
    const slot = await oneOffSlot(2);
    await claims(parentA);
    const id = await call(BOOK, [slot, beginner]);
    await claims(teacher);
    await db.query("UPDATE public.practice_slots SET status='cancelled' WHERE id=$1", [slot]);
    await db.query(CANCEL, [id, ""]);
    expect((await slots())[0]).toMatchObject({ booked_count: 0, status: "cancelled" });
  });
});

describe("每日練習人員", () => {
  it("單次與固定預約都列出，帶有姓名、班級、時段、地點與種類", async () => {
    const id = await template(2, null, 5, "二樓教室");
    await generate(2, 2);
    const single = await oneOffSlot(2);
    await claims(parentA);
    await call(BOOK_WEEKLY, [id, beginner]);
    await call(BOOK, [single, sibling]);
    await claims(parentB);
    await call(BOOK, [(await slots()).find((s) => s.template_id === id)!.id, other]);
    expect(await people(2)).toEqual([
      { student_name: "隔離測試 手足", class_name: "入門班", booking_type: "one_off", start: "10:00", end: "11:00", location: "隔離教室" },
      { student_name: "隔離測試 入門", class_name: "入門班", booking_type: "recurring", start: "17:00", end: "18:00", location: "二樓教室" },
      { student_name: "隔離測試 別家", class_name: "進階班", booking_type: "one_off", start: "17:00", end: "18:00", location: "二樓教室" },
    ]);
    expect(await people(3)).toEqual([]);
  });
  it("已取消的預約、已取消的時段與停用範本的固定預約都不列出", async () => {
    const id = await template(2);
    await generate(2, 9);
    const single = await oneOffSlot(2);
    await claims(parentA);
    await call(BOOK_WEEKLY, [id, beginner]);
    const gone = await call(BOOK, [single, sibling]);
    await db.query(CANCEL, [gone, ""]);
    expect((await people(2)).map((p) => p.student_name)).toEqual(["隔離測試 入門"]);
    await db.exec("UPDATE public.practice_slots SET status='cancelled' WHERE slot_date=current_date+2 AND template_id IS NOT NULL");
    expect(await people(2)).toEqual([]);
    expect(await people(9)).toHaveLength(1);
    await db.query("UPDATE public.practice_slot_templates SET is_active=false WHERE id=$1", [id]);
    expect(await people(9)).toEqual([]);
  });
  it("固定預約不會出現在預約之前的日期", async () => {
    const id = await template(0);
    await claims(parentA);
    await call(BOOK_WEEKLY, [id, beginner]);
    expect(await people(-7)).toEqual([]);
    expect(await people(7)).toHaveLength(1);
  });
  it("僅限老師查看，家長／學員與未登入者被拒絕", async () => {
    await template(1);
    await claims(parentA);
    await rejected(PEOPLE, [1], "僅限管理員操作");
    await claims(null);
    await rejected(PEOPLE, [1], "僅限管理員操作");
    await claims(teacher);
    await rejected("SELECT * FROM public.get_practice_participants(NULL)", [], "請指定日期");
  });
});

describe("練習預約與既有功能", () => {
  it("刪除學生時一併移除他的練習預約，名額釋出", async () => {
    const id = await template(1, null, 1);
    await generate(1, 7);
    await claims(parentA);
    await call(BOOK_WEEKLY, [id, beginner]);
    await claims(teacher);
    await db.query("SELECT public.admin_delete_student($1,'')", [beginner]);
    expect((await db.query("SELECT id FROM public.practice_bookings")).rows).toEqual([]);
    expect((await slots())[0]).toMatchObject({ booked_count: 0, status: "open" });
  });
});

describe("補上的欄位：時段的刪除時間與預約的建立時間", () => {
  const DELETE = "UPDATE public.practice_slots SET status='cancelled', deleted_at=now() WHERE id=$1";
  it("老師可以把時段標記為已刪除，但必須同時是已取消；清除刪除時間後可以重新開放", async () => {
    const slot = await oneOffSlot(1);
    await rejected("UPDATE public.practice_slots SET deleted_at=now() WHERE id=$1", [slot], "practice_slots_deleted_is_cancelled");
    expect((await db.query(DELETE, [slot])).affectedRows).toBe(1);
    await rejected("UPDATE public.practice_slots SET status='open' WHERE id=$1", [slot], "practice_slots_deleted_is_cancelled");
    await db.query("UPDATE public.practice_slots SET status='open', deleted_at=NULL WHERE id=$1", [slot]);
    expect((await slots()).map((s) => s.status)).toEqual(["open"]);
  });
  it("家長／學員看不到已刪除的時段，也不能自己標記刪除；老師仍看得到", async () => {
    const kept = await oneOffSlot(1);
    const gone = await oneOffSlot(2);
    await db.query(DELETE, [gone]);
    expect(await slots()).toHaveLength(2);
    await claims(parentA);
    expect((await slots()).map((s) => s.id)).toEqual([kept]);
    expect((await db.query(DELETE, [kept])).affectedRows).toBe(0);
  });
  it("已刪除的時段不能預約、不列入每日人員，範本也不會把那一天重新產生", async () => {
    const id = await template(1);
    expect(await generate(1, 1)).toBe(1);
    const slot = (await slots())[0]!.id;
    await claims(parentA);
    await call(BOOK, [slot, beginner]);
    expect(await people(1)).toHaveLength(1);
    await db.query(DELETE, [slot]);
    expect(await people(1)).toEqual([]);
    await claims(parentA);
    await rejected(BOOK, [slot, sibling], "這個練習時段已取消");
    expect(await generate(1, 1)).toBe(0);
    expect(id).toBeTruthy();
  });
  it("預約會自動記下建立時間，任何人都不能自行指定或修改", async () => {
    const slot = await oneOffSlot(1);
    await claims(parentA);
    const id = await call(BOOK, [slot, beginner]);
    const row = (await db.query("SELECT created_at = booked_at AS same, created_at IS NOT NULL AS filled FROM public.practice_bookings WHERE id=$1", [id])).rows[0];
    expect(row).toEqual({ same: true, filled: true });
    await rejected("UPDATE public.practice_bookings SET created_at=now() WHERE id=$1", [id], "permission denied");
    await claims(teacher);
    await rejected("UPDATE public.practice_bookings SET created_at=now() WHERE id=$1", [id], "permission denied");
  });
});
