// @vitest-environment node
import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

// All fixtures live only in embedded in-memory PostgreSQL. Never connects to Lovable Cloud.
let db: PGlite;
const parentA = "10000000-0000-0000-0000-000000000001";
const teacher = "10000000-0000-0000-0000-000000000003";
const a1 = "20000000-0000-0000-0000-000000000001";
const b1 = "20000000-0000-0000-0000-000000000002";
const c1 = "20000000-0000-0000-0000-000000000003";
const slot = "30000000-0000-0000-0000-000000000001";
const TODAY = "(now() at time zone 'Asia/Taipei')::date";

async function claims(id: string | null) {
  await db.query("SELECT set_config('request.jwt.claims', $1, true)", [
    JSON.stringify(id ? { sub: id, amr: [{ method: "password" }] } : {}),
  ]);
}
const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0]!;
/** Runs a call that must be rejected, then puts the transaction back in a usable state. */
async function rejected(sql: string, params: unknown[], message: string) {
  await db.exec("SAVEPOINT expected_error");
  await expect(db.query(sql, params)).rejects.toThrow(message);
  await db.exec("ROLLBACK TO SAVEPOINT expected_error");
}
async function schedule() {
  return (
    await one<{ id: string }>(
      `INSERT INTO public.student_class_schedules(student_id,weekday,start_time,end_time,effective_from)
       VALUES($1,6,'14:00','15:00',${TODAY}-60) RETURNING id`,
      [a1],
    )
  ).id;
}
/** A class for a1 the given number of days from today (Taipei), linked to a fixed time. */
async function session(scheduleId: string, days: number, status = "scheduled") {
  return (
    await one<{ id: string }>(
      `INSERT INTO public.class_sessions(student_id,schedule_id,class_date,start_time,end_time,status)
       VALUES($1,$2,${TODAY}+$3::int,'14:00','15:00',$4::public.class_session_status) RETURNING id`,
      [a1, scheduleId, days, status],
    )
  ).id;
}
async function booking(student: string, status: string, forSession: string | null = null, slotId = slot) {
  return (
    await one<{ id: string }>(
      `INSERT INTO public.makeup_bookings(slot_id,student_id,status,makeup_for_session_id)
       VALUES($1,$2,$3::public.booking_status,$4) RETURNING id`,
      [slotId, student, status, forSession],
    )
  ).id;
}
const ledger = async () =>
  (await one<{ n: number }>("SELECT count(*)::int AS n FROM public.class_balance_transactions")).n;
const balances = async () =>
  (await db.query("SELECT id, balance, used_classes FROM public.students ORDER BY id")).rows;
const sessionIds = async () =>
  (await db.query<{ id: string }>("SELECT id FROM public.class_sessions")).rows.map((row) => row.id);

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
    INSERT INTO public.students(id,name) VALUES('${a1}','隔離測試 A1'),('${b1}','隔離測試 B1'),('${c1}','隔離測試 C1');
    INSERT INTO public.parent_student_links(student_id,parent_phone) VALUES('${a1}','886900000001');
    INSERT INTO public.parent_invitation_codes(parent_phone,code_hash,created_by,claimed_at,claim_expires_at,claim_token_hash)
      VALUES('886900000001',repeat('a',64),'${teacher}',now(),now()+interval '15 minutes',repeat('a',64));
    INSERT INTO auth.users(id,phone,encrypted_password,raw_app_meta_data)
      VALUES('${parentA}','886900000001','test-hash',jsonb_build_object('parent_invitation_claim',repeat('a',64)));
    UPDATE auth.users SET phone_confirmed_at=now() WHERE id='${parentA}';
    INSERT INTO public.makeup_slots(id,slot_date,start_time,end_time,capacity) VALUES('${slot}',current_date+3,'14:00','15:00',5);`);
  await claims(teacher);
  for (const student of [a1, b1, c1])
    await db.query("SELECT public.admin_post_transaction($1,'add',4,'測試')", [student]);
});
afterEach(async () => {
  await db.exec("ROLLBACK");
});
afterAll(async () => {
  await db.close();
});

describe("刪除固定上課時間", () => {
  it("管理員刪除後固定時間不見了，未來未上課的課一併刪除，其他課、堂數與帳本都不變", async () => {
    const target = await schedule();
    const other = await schedule();
    const attended = await session(target, 0);
    await db.query("SELECT public.admin_mark_class_attendance($1,'attended','')", [attended]);
    const kept = {
      attended,
      past: await session(target, -7),
      absent: await session(target, -14, "absent"),
      leave: await session(target, 21, "leave_approved"),
      cancelled: await session(target, 28, "cancelled"),
      booked: await session(target, 35),
      otherSchedule: await session(other, 8),
    };
    await booking(a1, "pending", kept.booked);
    const removed = [await session(target, 7), await session(target, 14)];
    const before = { ledger: await ledger(), balances: await balances() };

    const result = await one<{ r: { removed: number } }>("SELECT public.admin_delete_class_schedule($1) AS r", [target]);

    expect(result.r).toEqual({ removed: 2 });
    expect((await db.query("SELECT 1 FROM public.student_class_schedules WHERE id=$1", [target])).rows).toHaveLength(0);
    expect((await db.query("SELECT 1 FROM public.student_class_schedules WHERE id=$1", [other])).rows).toHaveLength(1);
    const left = await sessionIds();
    expect(left.sort()).toEqual(Object.values(kept).sort());
    for (const id of removed) expect(left).not.toContain(id);
    // Classes that stay keep their status and lose only the link to the deleted fixed time.
    expect(
      (await db.query("SELECT status::text, schedule_id FROM public.class_sessions WHERE id=ANY($1) ORDER BY class_date", [
        [kept.absent, kept.past, kept.attended, kept.leave, kept.cancelled, kept.booked],
      ])).rows,
    ).toEqual(
      ["absent", "scheduled", "attended", "leave_approved", "cancelled", "scheduled"].map((status) => ({ status, schedule_id: null })),
    );
    expect(await ledger()).toBe(before.ledger);
    expect(await balances()).toEqual(before.balances);
    expect((await one<{ status: string }>("SELECT status::text FROM public.makeup_bookings WHERE student_id=$1", [a1])).status).toBe("pending");
  });
  it("第二次刪除同一筆會報找不到", async () => {
    const target = await schedule();
    await db.query("SELECT public.admin_delete_class_schedule($1)", [target]);
    await rejected("SELECT public.admin_delete_class_schedule($1)", [target], "找不到這筆固定上課時間");
  });
  it("家長／學員與未登入者不能刪除，資料不變", async () => {
    const target = await schedule();
    const future = await session(target, 7);
    await claims(parentA);
    await rejected("SELECT public.admin_delete_class_schedule($1)", [target], "僅限管理員操作");
    await claims(null);
    await rejected("SELECT public.admin_delete_class_schedule($1)", [target], "僅限管理員操作");
    await db.exec("SAVEPOINT as_role; SET LOCAL ROLE anon");
    await expect(db.query("SELECT public.admin_delete_class_schedule($1)", [target])).rejects.toThrow("permission denied");
    await db.exec("ROLLBACK TO SAVEPOINT as_role");
    expect((await db.query("SELECT 1 FROM public.student_class_schedules WHERE id=$1", [target])).rows).toHaveLength(1);
    expect(await sessionIds()).toEqual([future]);
  });
});

describe("刪除補課時段", () => {
  it("待審核與已核准的預約一併取消，已完成的預約與扣堂完全不動，時段不再出現也不能預約", async () => {
    const pending = await booking(a1, "pending");
    const approved = await booking(b1, "approved");
    const done = await booking(c1, "approved");
    await db.query("SELECT public.admin_complete_booking($1,'')", [done]);
    const before = {
      ledger: await ledger(),
      balances: await balances(),
      done: await one("SELECT status::text, admin_note, reviewed_at, updated_at FROM public.makeup_bookings WHERE id=$1", [done]),
    };

    const result = await one<{ r: { cancelled: number } }>("SELECT public.admin_delete_makeup_slot($1,'教室整修') AS r", [slot]);

    expect(result.r).toEqual({ cancelled: 2 });
    expect(
      (await db.query("SELECT status::text, admin_note, reviewed_by FROM public.makeup_bookings WHERE id=ANY($1)", [[pending, approved]])).rows,
    ).toEqual(Array(2).fill({ status: "cancelled", admin_note: "補課時段已刪除：教室整修", reviewed_by: teacher }));
    expect(
      await one("SELECT status::text, admin_note, reviewed_at, updated_at FROM public.makeup_bookings WHERE id=$1", [done]),
    ).toEqual(before.done);
    expect((await db.query("SELECT 1 FROM public.attendance_records WHERE booking_id=$1", [done])).rows).toHaveLength(1);
    expect(await ledger()).toBe(before.ledger);
    expect(await balances()).toEqual(before.balances);
    // Gone from every list that leaves deleted slots out, and from what families can book.
    expect((await db.query("SELECT 1 FROM public.makeup_slots WHERE deleted_at IS NULL")).rows).toHaveLength(0);
    expect((await db.query("SELECT 1 FROM public.makeup_slots WHERE status='open'")).rows).toHaveLength(0);
    expect(await one("SELECT status::text, booked_count FROM public.makeup_slots WHERE id=$1", [slot])).toEqual({
      status: "cancelled",
      booked_count: 1,
    });
    await claims(parentA);
    await rejected("SELECT public.request_makeup_booking($1,$2,'')", [slot, a1], "這個時段目前未開放預約");
    await claims(teacher);
    await rejected("SELECT public.admin_delete_makeup_slot($1,'')", [slot], "找不到這個補課時段");
    await rejected("UPDATE public.makeup_slots SET status='open' WHERE id=$1", [slot], "makeup_slots_deleted_is_cancelled");
  });
  it("請假的課原本連到的預約被取消後，那堂課仍是已請假、可以重新預約", async () => {
    const target = await schedule();
    const leave = await session(target, 21, "leave_approved");
    await booking(a1, "approved", leave);
    await db.query("SELECT public.admin_delete_makeup_slot($1,NULL)", [slot]);
    expect(await one("SELECT status::text, booking_id FROM public.class_sessions WHERE id=$1", [leave])).toEqual({
      status: "leave_approved",
      booking_id: null,
    });
    expect((await one<{ admin_note: string }>("SELECT admin_note FROM public.makeup_bookings WHERE student_id=$1", [a1])).admin_note).toBe("補課時段已刪除");
  });
  it("從每週重複範本產生的時段：刪除後範本還在，重新產生也不會把那一天加回來", async () => {
    const template = (
      await one<{ id: string }>(
        `INSERT INTO public.makeup_slot_templates(weekday,start_time,end_time,capacity,class_name,created_by)
         VALUES(extract(dow from current_date+2)::int,'17:00','18:00',3,'入門班',$1) RETURNING id`,
        [teacher],
      )
    ).id;
    const generate = "SELECT public.generate_makeup_slots_from_templates(current_date+1,current_date+3) AS n";
    expect((await one<{ n: number }>(generate)).n).toBe(1);
    const generated = (await one<{ id: string }>("SELECT id FROM public.makeup_slots WHERE template_id=$1", [template])).id;

    await db.query("SELECT public.admin_delete_makeup_slot($1,'')", [generated]);

    expect(await one("SELECT is_active FROM public.makeup_slot_templates WHERE id=$1", [template])).toEqual({ is_active: true });
    expect((await db.query("SELECT 1 FROM public.makeup_slots WHERE template_id=$1 AND deleted_at IS NULL", [template])).rows).toHaveLength(0);
    expect((await one<{ n: number }>(generate)).n).toBe(0);
    expect((await db.query("SELECT 1 FROM public.makeup_slots WHERE template_id=$1 AND deleted_at IS NULL", [template])).rows).toHaveLength(0);
    // The one-off slot next to it is untouched.
    expect(await one("SELECT status::text, deleted_at FROM public.makeup_slots WHERE id=$1", [slot])).toEqual({ status: "open", deleted_at: null });
  });
  it("家長／學員與未登入者不能刪除，時段與預約不變", async () => {
    const pending = await booking(a1, "pending");
    await claims(parentA);
    await rejected("SELECT public.admin_delete_makeup_slot($1,'')", [slot], "僅限管理員操作");
    await claims(null);
    await rejected("SELECT public.admin_delete_makeup_slot($1,'')", [slot], "僅限管理員操作");
    await db.exec("SAVEPOINT as_role; SET LOCAL ROLE anon");
    await expect(db.query("SELECT public.admin_delete_makeup_slot($1,'')", [slot])).rejects.toThrow("permission denied");
    await db.exec("ROLLBACK TO SAVEPOINT as_role");
    await claims(parentA);
    await db.exec("SAVEPOINT as_parent; SET LOCAL ROLE authenticated");
    // The delete marker is not writable by any app account, only by the function.
    await expect(db.query("UPDATE public.makeup_slots SET deleted_at=now() WHERE id=$1", [slot])).rejects.toThrow("permission denied");
    await db.exec("ROLLBACK TO SAVEPOINT as_parent");
    await claims(teacher);
    await db.exec("SAVEPOINT as_teacher; SET LOCAL ROLE authenticated");
    await expect(db.query("UPDATE public.makeup_slots SET deleted_at=now() WHERE id=$1", [slot])).rejects.toThrow("permission denied");
    await db.exec("ROLLBACK TO SAVEPOINT as_teacher; SAVEPOINT as_teacher; SET LOCAL ROLE authenticated");
    // The teacher still edits the ordinary fields directly.
    expect((await db.query("UPDATE public.makeup_slots SET capacity=6, note='改名額' WHERE id=$1", [slot])).affectedRows).toBe(1);
    await db.exec("ROLLBACK TO SAVEPOINT as_teacher");
    expect(await one("SELECT status::text, deleted_at, booked_count FROM public.makeup_slots WHERE id=$1", [slot])).toEqual({
      status: "open",
      deleted_at: null,
      booked_count: 1,
    });
    expect((await one<{ status: string }>("SELECT status::text FROM public.makeup_bookings WHERE id=$1", [pending])).status).toBe("pending");
  });
});
