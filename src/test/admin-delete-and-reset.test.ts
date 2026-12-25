// @vitest-environment node
import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { generateTemporaryPassword } from "@/lib/temp-password";

// All fixtures live only in embedded in-memory PostgreSQL. Never connects to Lovable Cloud.
// Covers the paths the new delete UI triggers that the older suites do not:
// an approved (not just pending) booking cancelled by deleting its class, and the
// counts the delete-student confirmation dialog shows.
let db: PGlite;
const parentA = "10000000-0000-0000-0000-000000000001";
const parentB = "10000000-0000-0000-0000-000000000002";
const teacher = "10000000-0000-0000-0000-000000000003";
const a1 = "20000000-0000-0000-0000-000000000001";
const b1 = "20000000-0000-0000-0000-000000000003";
const slot = "30000000-0000-0000-0000-000000000001";

async function claims(id: string, method = "password") {
  await db.query("SELECT set_config('request.jwt.claims', $1, true)", [
    JSON.stringify({ sub: id, amr: [{ method }] }),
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
/** A class for a1 that starts the given number of hours from now, in Taipei wall-clock time. */
async function sessionIn(hours: number) {
  return (
    await db.query<{ id: string }>(
      `INSERT INTO public.class_sessions(student_id,class_date,start_time,end_time)
       SELECT $1, t::date, t::time, '23:59:59'
       FROM (SELECT (now() + make_interval(hours => $2)) AT TIME ZONE 'Asia/Taipei' AS t) x RETURNING id`,
      [a1, hours],
    )
  ).rows[0]!.id;
}
/** a1 takes leave from a class and books a makeup for it; returns both ids. The booking is pending. */
async function leaveAndBook() {
  const id = await sessionIn(30);
  await db.exec(
    `INSERT INTO public.makeup_slots(id,slot_date,start_time,end_time,capacity) VALUES('${slot}',current_date+3,'14:00','15:00',2);`,
  );
  await claims(parentA);
  await db.query("SELECT public.request_class_leave($1,'家庭因素')", [id]);
  const booking = (
    await db.query<{ id: string }>(
      "SELECT public.request_makeup_booking_for_session($1,$2,'',$3) AS id",
      [slot, a1, id],
    )
  ).rows[0]!.id;
  await claims(teacher);
  return { id, booking };
}
const one = async <T>(sql: string, params: unknown[] = []) =>
  (await db.query<T>(sql, params)).rows[0]!;
const count = async (table: string, where: string, params: unknown[] = []) =>
  (
    await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM public.${table} WHERE ${where}`,
      params,
    )
  ).n;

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
    INSERT INTO public.students(id,name) VALUES('${a1}','隔離測試 A1'),('${b1}','隔離測試 B1');
    INSERT INTO public.parent_student_links(student_id,parent_phone) VALUES('${a1}','886900000001'),('${b1}','886900000002');`);
  await parentAccount(parentA, "886900000001", "a");
  await parentAccount(parentB, "886900000002", "b");
  await claims(teacher);
});
afterEach(async () => {
  await db.exec("ROLLBACK");
});
afterAll(async () => {
  await db.close();
});

describe("臨時密碼產生器", () => {
  it("預設 16 碼、只含英數且不含易混淆字元，符合資料庫 12 到 72 碼的規則", () => {
    for (let i = 0; i < 100; i++) {
      const password = generateTemporaryPassword();
      expect(password).toHaveLength(16);
      expect(password).toMatch(/^[A-Za-z0-9]+$/);
      expect(password).not.toMatch(/[0O1lI]/);
    }
  });

  it("指定長度有效，每次產生的密碼都不相同", () => {
    expect(generateTemporaryPassword(12)).toHaveLength(12);
    expect(generateTemporaryPassword(72)).toHaveLength(72);
    const seen = new Set(Array.from({ length: 100 }, () => generateTemporaryPassword()));
    expect(seen.size).toBe(100);
  });
});

describe("刪除課堂：已核准的補課預約", () => {
  it("刪除請假的課時，已核准的補課預約一併取消並釋出名額，不動堂數", async () => {
    const { id, booking } = await leaveAndBook();
    await db.query("SELECT public.admin_review_booking($1,'approve','')", [booking]);
    expect(
      (
        await one<{ status: string }>("SELECT status FROM public.makeup_bookings WHERE id=$1", [
          booking,
        ])
      ).status,
    ).toBe("approved");
    expect(
      (
        await one<{ n: number }>("SELECT booked_count AS n FROM public.makeup_slots WHERE id=$1", [
          slot,
        ])
      ).n,
    ).toBe(1);
    const balanceBefore = (
      await one<{ balance: number }>("SELECT balance FROM public.students WHERE id=$1", [a1])
    ).balance;

    await db.query("SELECT public.admin_delete_class_session($1,'停課')", [id]);

    expect(
      (await db.query("SELECT id FROM public.class_sessions WHERE id=$1", [id])).rows,
    ).toHaveLength(0);
    expect(
      await one(
        `SELECT b.status, b.admin_note, b.makeup_for_session_id AS session,
           (SELECT booked_count FROM public.makeup_slots WHERE id=b.slot_id) AS booked
         FROM public.makeup_bookings b WHERE b.id=$1`,
        [booking],
      ),
    ).toEqual({
      status: "cancelled",
      admin_note: "課堂已刪除：停課",
      session: null,
      booked: 0,
    });
    expect(
      (await one<{ balance: number }>("SELECT balance FROM public.students WHERE id=$1", [a1]))
        .balance,
    ).toBe(balanceBefore);
  });
});

describe("刪除學生確認對話框的摘要計數", () => {
  it("五個計數與實際資料一致", async () => {
    await db.exec(`SELECT public.admin_post_transaction('${a1}','add',4,'隔離測試');`);
    await db.exec(
      `INSERT INTO public.student_class_schedules(student_id,weekday,start_time,end_time,location,effective_from)
       VALUES('${a1}',6,'14:00','15:00','隔離教室','2026-01-01');`,
    );
    await sessionIn(100);
    await leaveAndBook();

    // Same conditions the getStudentDeleteSummary server function counts with.
    expect(await count("class_sessions", "student_id=$1", [a1])).toBe(2);
    expect(await count("makeup_bookings", "student_id=$1", [a1])).toBe(1);
    expect(await count("class_balance_transactions", "student_id=$1", [a1])).toBe(1);
    expect(await count("student_class_schedules", "student_id=$1", [a1])).toBe(1);
    expect(await count("parent_student_links", "student_id=$1", [a1])).toBe(1);
  });
});
