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
const noClass = "20000000-0000-0000-0000-000000000002";
const other = "20000000-0000-0000-0000-000000000003";
const slot = "30000000-0000-0000-0000-000000000001";
const MISMATCH = "此補課時段是給進階班的，請選擇符合班級的時段";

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
/** A future open slot for the given class; null leaves the slot open to every class. */
async function makeSlot(className: string | null, capacity = 5) {
  await db.query(
    `INSERT INTO public.makeup_slots(id,slot_date,start_time,end_time,capacity,class_name) VALUES($1,current_date+3,'14:00','15:00',$2,$3)`,
    [slot, capacity, className],
  );
}
async function book(student: string) {
  return (
    await db.query<{ id: string }>("SELECT public.request_makeup_booking($1,$2,'') AS id", [slot, student])
  ).rows[0]!.id;
}
async function leaveSession(student: string) {
  return (
    await db.query<{ id: string }>(
      `INSERT INTO public.class_sessions(student_id,class_date,start_time,end_time,status)
       VALUES($1,current_date+1,'10:00','11:00','leave_approved') RETURNING id`,
      [student],
    )
  ).rows[0]!.id;
}
const bookingCount = async () =>
  (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM public.makeup_bookings")).rows[0]!.n;
/** Runs a call that must be rejected, then puts the transaction back in a usable state. */
async function rejected(sql: string, params: unknown[], message: string) {
  await db.exec("SAVEPOINT expected_error");
  await expect(db.query(sql, params)).rejects.toThrow(message);
  await db.exec("ROLLBACK TO SAVEPOINT expected_error");
}
const BOOK = "SELECT public.request_makeup_booking($1,$2,'')";
const BOOK_FOR = "SELECT public.request_makeup_booking_for_session($1,$2,'',$3)";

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
    INSERT INTO public.students(id,name,class_name) VALUES('${beginner}','隔離測試 入門','入門班'),('${noClass}','隔離測試 未分班',NULL),('${other}','隔離測試 別家','進階班');
    INSERT INTO public.parent_student_links(student_id,parent_phone) VALUES('${beginner}','886900000001'),('${noClass}','886900000001'),('${other}','886900000002');`);
  await parentAccount(parentA, "886900000001", "a");
  await parentAccount(parentB, "886900000002", "b");
  await claims(parentA);
});
afterEach(async () => {
  await db.exec("ROLLBACK");
});
afterAll(async () => {
  await db.close();
});

describe("補課時段的班級分級", () => {
  it("時段班級只能是入門班、初階班、進階班或留空", async () => {
    await claims(teacher);
    for (const [i, name] of ["入門班", "初階班", "進階班", null].entries()) {
      await db.query(
        `INSERT INTO public.makeup_slots(slot_date,start_time,end_time,capacity,class_name) VALUES(current_date+$1::int,'14:00','15:00',1,$2)`,
        [i + 10, name],
      );
    }
    for (const bad of ["入門", "進階", "beginner", ""]) {
      await rejected(
        `INSERT INTO public.makeup_slots(slot_date,start_time,end_time,capacity,class_name) VALUES(current_date+20,'14:00','15:00',1,$1)`,
        [bad],
        "makeup_slots_class_name_check",
      );
    }
  });
  it("沒有指定班級的新時段預設為不限班級", async () => {
    await db.exec(`INSERT INTO public.makeup_slots(id,slot_date,start_time,end_time,capacity) VALUES('${slot}',current_date+3,'14:00','15:00',1)`);
    const row = (await db.query<{ class_name: string | null }>("SELECT class_name FROM public.makeup_slots WHERE id=$1", [slot])).rows[0]!;
    expect(row.class_name).toBeNull();
  });
  it("班級相符可以預約", async () => {
    await makeSlot("入門班");
    const id = await book(beginner);
    const row = (await db.query<{ status: string; booked_count: number }>(
      "SELECT b.status, s.booked_count FROM public.makeup_bookings b JOIN public.makeup_slots s ON s.id=b.slot_id WHERE b.id=$1",
      [id],
    )).rows[0]!;
    expect(row).toEqual({ status: "pending", booked_count: 1 });
  });
  it("班級相符時，指定補哪一堂課的預約也可以送出", async () => {
    await makeSlot("入門班");
    const session = await leaveSession(beginner);
    const id = (await db.query<{ id: string }>(`${BOOK_FOR} AS id`, [slot, beginner, session])).rows[0]!.id;
    const row = (await db.query<{ s: string }>("SELECT makeup_for_session_id AS s FROM public.makeup_bookings WHERE id=$1", [id])).rows[0]!;
    expect(row.s).toBe(session);
  });
  it("班級不符被拒絕，錯誤訊息指出時段的班級，且不佔名額", async () => {
    await makeSlot("進階班");
    await rejected(BOOK, [slot, beginner], MISMATCH);
    const session = await leaveSession(beginner);
    await rejected(BOOK_FOR, [slot, beginner, session], MISMATCH);
    expect(await bookingCount()).toBe(0);
    const row = (await db.query<{ booked_count: number }>("SELECT booked_count FROM public.makeup_slots WHERE id=$1", [slot])).rows[0]!;
    expect(row.booked_count).toBe(0);
  });
  it("尚未設定班級的學生不能預約有指定班級的時段", async () => {
    await makeSlot("進階班");
    await rejected(BOOK, [slot, noClass], MISMATCH);
  });
  it("時段沒有指定班級時，任何班級與未分班的學生都可以預約", async () => {
    await makeSlot(null);
    await book(beginner);
    await book(noClass);
    await claims(parentB);
    await book(other);
    expect(await bookingCount()).toBe(3);
  });
  it("未登入、只有簡訊驗證或沒有綁定這位學生的帳號，即使班級相符仍被拒絕", async () => {
    await makeSlot("入門班");
    await claims(null);
    await rejected(BOOK, [slot, beginner], "請先登入");
    await claims(parentA, "otp");
    await rejected(BOOK, [slot, beginner], "請使用手機號碼與密碼登入");
    await claims(parentB);
    await rejected(BOOK, [slot, beginner], "只能為已綁定的孩子預約");
    await claims(teacher);
    await rejected(BOOK, [slot, beginner], "只能為已綁定的孩子預約");
    expect(await bookingCount()).toBe(0);
  });
  it("老師可以指定與更改時段的班級，家長／學員不能", async () => {
    await claims(teacher);
    await db.exec("SET LOCAL ROLE authenticated");
    const slot = (
      await db.query<{ id: string }>(
        `INSERT INTO public.makeup_slots(slot_date,start_time,end_time,capacity,class_name) VALUES(current_date+3,'14:00','15:00',5,'初階班') RETURNING id`,
      )
    ).rows[0]!.id;
    const updated = await db.query("UPDATE public.makeup_slots SET class_name='進階班' WHERE id=$1", [slot]);
    expect(updated.affectedRows).toBe(1);

    await claims(parentA);
    const blocked = await db.query("UPDATE public.makeup_slots SET class_name='入門班' WHERE id=$1", [slot]);
    expect(blocked.affectedRows).toBe(0);
    await db.exec("SAVEPOINT expected_error");
    await expect(
      db.query(`INSERT INTO public.makeup_slots(slot_date,start_time,end_time,capacity,class_name) VALUES(current_date+4,'14:00','15:00',5,'入門班')`),
    ).rejects.toThrow("row-level security");
    await db.exec("ROLLBACK TO SAVEPOINT expected_error; RESET ROLE");
    const row = (await db.query<{ class_name: string }>("SELECT class_name FROM public.makeup_slots WHERE id=$1", [slot])).rows[0]!;
    expect(row.class_name).toBe("進階班");
  });
  it("名額與重複預約的檢查維持原樣", async () => {
    await db.exec(`UPDATE public.students SET class_name='入門班' WHERE id='${noClass}'`);
    await makeSlot("入門班", 1);
    await book(beginner);
    await rejected(BOOK, [slot, beginner], "這位孩子已經預約過這個時段");
    await rejected(BOOK, [slot, noClass], "這個時段名額已滿");
  });
});
