// @vitest-environment node
import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  makeupsByDate,
  periodBoundsForMonth,
  periodClassCounts,
  SESSION_STATUS_LABEL,
  type SessionStatus,
} from "@/lib/class-calendar";

// All fixtures live only in embedded in-memory PostgreSQL. Never connects to Lovable Cloud.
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
const sessionStatus = async (id: string) =>
  (await db.query<{ status: string }>("SELECT status FROM public.class_sessions WHERE id=$1", [id]))
    .rows[0]?.status;
const balance = async () =>
  (await db.query<{ balance: number }>("SELECT balance FROM public.students WHERE id=$1", [a1]))
    .rows[0]?.balance;
/** Runs a call that must be rejected, then puts the transaction back in a usable state. */
async function rejected(sql: string, params: unknown[], message: string) {
  await db.exec("SAVEPOINT expected_error");
  await expect(db.query(sql, params)).rejects.toThrow(message);
  await db.exec("ROLLBACK TO SAVEPOINT expected_error");
}
/** This student's sessions, as the parent page counts them for a billing period. */
async function periodSessions() {
  return (
    await db.query<{ class_date: string; status: SessionStatus }>(
      "SELECT to_char(class_date,'YYYY-MM-DD') AS class_date, status FROM public.class_sessions WHERE student_id=$1 ORDER BY class_date",
      [a1],
    )
  ).rows;
}
/** This student's makeup bookings, shaped for the parent calendar's makeupsByDate. */
async function bookingRows() {
  const rows = (
    await db.query<{
      student_id: string;
      status: string;
      slot_date: string | null;
      start_time: string | null;
    }>(
      `SELECT b.student_id, b.status, to_char(s.slot_date,'YYYY-MM-DD') AS slot_date,
              to_char(s.start_time,'HH24:MI') AS start_time
       FROM public.makeup_bookings b LEFT JOIN public.makeup_slots s ON s.id = b.slot_id
       WHERE b.student_id = $1`,
      [a1],
    )
  ).rows;
  return rows.map((row) => ({
    student_id: row.student_id,
    status: row.status as
      "pending" | "approved" | "completed" | "no_show" | "rejected" | "cancelled",
    slot:
      row.slot_date && row.start_time
        ? { slot_date: row.slot_date, start_time: row.start_time }
        : null,
  }));
}

/** Leave → book → approve → attend → complete. Returns the leave session and the booking. */
async function completeFlow() {
  const id = await sessionIn(30);
  await db.exec(`INSERT INTO public.makeup_slots(id,slot_date,start_time,end_time,capacity) VALUES('${slot}',current_date+3,'14:00','15:00',2);
      SELECT public.admin_post_transaction('${a1}','add',4,'隔離測試');`);
  await claims(parentA);
  await db.query("SELECT public.request_class_leave($1,'家庭因素')", [id]);
  const booking = (
    await db.query<{ id: string }>(
      "SELECT public.request_makeup_booking_for_session($1,$2,'',$3) AS id",
      [slot, a1, id],
    )
  ).rows[0]!.id;
  await claims(teacher);
  await db.query("SELECT public.admin_review_booking($1,'approve','')", [booking]);
  await db.query("SELECT public.admin_record_attendance($1,'attended','')", [booking]);
  await db.query("SELECT public.admin_complete_booking($1,'')", [booking]);
  return { sessionId: id, booking };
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

describe("取消完成補課", () => {
  it("取消完成後：堂數還回、期別不再算已用、日曆不再顯示已補課", async () => {
    const { sessionId, booking } = await completeFlow();
    expect(await balance()).toBe(3);
    expect(await sessionStatus(sessionId)).toBe("makeup_completed");

    const sessionsBefore = await periodSessions();
    const month = sessionsBefore[0]!.class_date.slice(0, 7);
    const bounds = periodBoundsForMonth("monthly", month);
    expect(periodClassCounts("monthly", sessionsBefore, bounds)).toMatchObject({
      total: 4,
      used: 1,
      remaining: 3,
    });
    const slotDate = (await bookingRows())[0]!.slot!.slot_date;
    expect(makeupsByDate(await bookingRows(), a1).get(slotDate)).toHaveLength(1);
    expect(SESSION_STATUS_LABEL["makeup_completed"]).toBe("已補課");

    await db.query("SELECT public.admin_cancel_completed_booking($1,'學生沒來')", [booking]);

    // 堂數還回：餘額 4，異動紀錄有一筆 +1 的撤銷，備註寫明原因。
    expect(await balance()).toBe(4);
    const reversal = (
      await db.query<{ amount: number; note: string }>(
        "SELECT amount, note FROM public.class_balance_transactions WHERE booking_id=$1 AND type='reversal'",
        [booking],
      )
    ).rows[0]!;
    expect(reversal).toEqual({ amount: 1, note: "取消完成：學生沒來" });
    const row = (
      await db.query<{ status: string; admin_note: string; reviewed_by: string }>(
        "SELECT status, admin_note, reviewed_by FROM public.makeup_bookings WHERE id=$1",
        [booking],
      )
    ).rows[0]!;
    expect(row).toMatchObject({
      status: "cancelled",
      admin_note: "學生沒來",
      reviewed_by: teacher,
    });

    // 請假的課改回已請假：期別不再算已用，日曆顯示「已請假」而不是「已補課」。
    expect(await sessionStatus(sessionId)).toBe("leave_approved");
    expect(periodClassCounts("monthly", await periodSessions(), bounds)).toMatchObject({
      total: 4,
      used: 0,
      remaining: 4,
    });
    expect(makeupsByDate(await bookingRows(), a1).get(slotDate)).toBeUndefined();
    expect(SESSION_STATUS_LABEL["leave_approved"]).toBe("已請假");
  });

  it("重複取消被拒絕，不會重複還堂", async () => {
    const { booking } = await completeFlow();
    await db.query("SELECT public.admin_cancel_completed_booking($1,'學生沒來')", [booking]);
    expect(await balance()).toBe(4);
    await rejected(
      "SELECT public.admin_cancel_completed_booking($1,'再按一次')",
      [booking],
      "只有已完成的補課預約可以取消完成",
    );
    expect(await balance()).toBe(4);
    expect(
      (
        await db.query<{ n: number }>(
          "SELECT count(*)::int AS n FROM public.class_balance_transactions WHERE booking_id=$1 AND type='reversal'",
          [booking],
        )
      ).rows[0]!.n,
    ).toBe(1);
  });
});
