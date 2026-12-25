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
/** A Saturday schedule for a1 that starts on the given date. */
async function saturdaySchedule(effectiveFrom: string, start = "14:00", end = "15:00") {
  return (
    await db.query<{ id: string }>(
      `INSERT INTO public.student_class_schedules(student_id,weekday,start_time,end_time,location,effective_from)
       VALUES($1,6,$2,$3,'隔離教室',$4) RETURNING id`,
      [a1, start, end, effectiveFrom],
    )
  ).rows[0]!.id;
}
async function generate(month: string, student = a1) {
  return (
    await db.query<{ n: number }>("SELECT public.generate_class_sessions($1,$2) AS n", [
      student,
      month,
    ])
  ).rows[0]!.n;
}
async function dates(student = a1) {
  return (
    await db.query<{ d: string }>(
      "SELECT to_char(class_date,'YYYY-MM-DD') AS d FROM public.class_sessions WHERE student_id=$1 ORDER BY class_date",
      [student],
    )
  ).rows.map((row) => row.d);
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
const status = async (id: string) =>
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

describe("固定上課時間展開為每月課表", () => {
  it("五個週六的月份只產生前四堂，第五個週六不產生", async () => {
    // 2026 年 5 月的週六：2、9、16、23、30
    await saturdaySchedule("2026-01-01");
    expect(await generate("2026-05-01")).toBe(4);
    expect(await dates()).toEqual(["2026-05-02", "2026-05-09", "2026-05-16", "2026-05-23"]);
  });
  it("重複產生不會重複建立，也不會多扣堂", async () => {
    await saturdaySchedule("2026-01-01");
    await generate("2026-05-01");
    expect(await generate("2026-05-15")).toBe(0);
    expect(await dates()).toHaveLength(4);
    expect(await balance()).toBe(0);
  });
  it("月中加入只產生生效日之後的上課日，第五個週六仍然跳過", async () => {
    await saturdaySchedule("2026-05-10");
    expect(await generate("2026-05-01")).toBe(2);
    expect(await dates()).toEqual(["2026-05-16", "2026-05-23"]);
  });
  it("兩組固定時間合計只取當月前四堂", async () => {
    await saturdaySchedule("2026-01-01");
    await db.query(
      `INSERT INTO public.student_class_schedules(student_id,weekday,start_time,end_time,effective_from) VALUES($1,0,'10:00','11:00','2026-01-01')`,
      [a1],
    );
    // 週六 2、9…與週日 3、10…合在一起，依日期只取前四個
    expect(await generate("2026-05-01")).toBe(4);
    expect(await dates()).toEqual(["2026-05-02", "2026-05-03", "2026-05-09", "2026-05-10"]);
  });
  it("換時段不影響已產生的課表，只影響之後新產生的期別", async () => {
    const old = await saturdaySchedule("2026-01-01", "14:00", "15:00");
    await generate("2026-05-01");
    await db.query("UPDATE public.student_class_schedules SET is_active=false WHERE id=$1", [old]);
    // 新時段從下一期的開始日（5/29）生效
    await saturdaySchedule("2026-05-29", "16:00", "17:00");
    await generate("2026-05-01");
    await generate("2026-06-01");
    const rows = (
      await db.query<{ m: string; t: string }>(
        "SELECT DISTINCT to_char(class_date,'MM') AS m, to_char(start_time,'HH24:MI') AS t FROM public.class_sessions WHERE student_id=$1 ORDER BY 1",
        [a1],
      )
    ).rows;
    expect(rows).toEqual([
      { m: "05", t: "14:00" },
      { m: "05", t: "16:00" },
      { m: "06", t: "16:00" },
    ]);
    expect((await dates()).slice(0, 5)).toEqual([
      "2026-05-02",
      "2026-05-09",
      "2026-05-16",
      "2026-05-23",
      "2026-05-30",
    ]);
    expect(await dates()).toHaveLength(8);
  });
  const regenerate = async (day: string) =>
    (
      await db.query<{ r: { added: number; removed: number } }>(
        "SELECT public.admin_regenerate_class_sessions($1,$2) AS r",
        [a1, day],
      )
    ).rows[0]!.r;
  const statuses = async () =>
    (
      await db.query<{ d: string; s: string; t: string }>(
        "SELECT to_char(class_date,'MM-DD') AS d, status::text AS s, to_char(start_time,'HH24:MI') AS t FROM public.class_sessions WHERE student_id=$1 ORDER BY class_date",
        [a1],
      )
    ).rows.map((row) => `${row.d} ${row.s} ${row.t}`);
  /** Saturday classes for 12/29–1/28 with 1/2 attended and 1/9 on leave, then Saturday is replaced by Sunday from 1/15. */
  async function switchToSunday() {
    const old = await saturdaySchedule("2026-01-01");
    expect(await generate("2026-12-29")).toBe(4);
    await db.query(
      "UPDATE public.class_sessions SET status='attended' WHERE student_id=$1 AND class_date='2027-01-02'",
      [a1],
    );
    await db.query(
      "UPDATE public.class_sessions SET status='leave_approved', leave_reason='生病' WHERE student_id=$1 AND class_date='2027-01-09'",
      [a1],
    );
    await db.query("UPDATE public.student_class_schedules SET is_active=false WHERE id=$1", [old]);
    await db.query(
      `INSERT INTO public.student_class_schedules(student_id,weekday,start_time,end_time,effective_from) VALUES($1,0,'15:00','16:00','2027-01-15')`,
      [a1],
    );
  }
  it("期中換時段後重新產生：已上課與已請假的課不動，未來的舊時段課被新時段取代，總數不超過四堂", async () => {
    await switchToSunday();
    expect(await regenerate("2027-01-10")).toEqual({ added: 2, removed: 2 });
    expect(await statuses()).toEqual([
      "01-02 attended 14:00",
      "01-09 leave_approved 14:00",
      "01-17 scheduled 15:00",
      "01-24 scheduled 15:00",
    ]);
  });
  it("重新產生按兩次結果相同，不會重複加課", async () => {
    await switchToSunday();
    await regenerate("2027-01-10");
    const first = await statuses();
    expect(await regenerate("2027-01-10")).toEqual({ added: 0, removed: 0 });
    expect(await statuses()).toEqual(first);
  });
  it("先前疊加出來的六堂課，重新產生後修正回四堂", async () => {
    await switchToSunday();
    // 舊版按鈕留下的狀態：週六課還在，又多了週日課
    await db.query(
      `INSERT INTO public.class_sessions(student_id,class_date,start_time,end_time)
       VALUES($1,'2027-01-17','15:00','16:00'),($1,'2027-01-24','15:00','16:00')`,
      [a1],
    );
    expect(await dates()).toHaveLength(6);
    await regenerate("2027-01-10");
    expect(await dates()).toEqual(["2027-01-02", "2027-01-09", "2027-01-17", "2027-01-24"]);
  });
  it("重新產生不會動到已連到補課預約的課，也保留老師調整過時間的單堂課", async () => {
    await saturdaySchedule("2026-01-01");
    await generate("2026-12-29");
    const ids = (
      await db.query<{ id: string }>(
        "SELECT id FROM public.class_sessions WHERE student_id=$1 ORDER BY class_date",
        [a1],
      )
    ).rows.map((r) => r.id);
    await db.query(
      "UPDATE public.class_sessions SET start_time='17:00', end_time='18:00' WHERE id=$1",
      [ids[2]],
    );
    expect(await regenerate("2027-01-10")).toEqual({ added: 0, removed: 0 });
    expect((await statuses())[2]).toBe("01-16 scheduled 17:00");
    // 停用固定時間後：有補課預約指向的課保留，其餘未來的課移除
    await db.query(
      "UPDATE public.student_class_schedules SET is_active=false WHERE student_id=$1",
      [a1],
    );
    await db.query(
      `INSERT INTO public.makeup_slots(id,slot_date,start_time,end_time,capacity,created_by) VALUES($1,'2027-02-01','18:00','19:00',3,$2)`,
      [slot, teacher],
    );
    await db.query(
      `INSERT INTO public.makeup_bookings(student_id,slot_id,requested_by,makeup_for_session_id) VALUES($1,$2,$3,$4)`,
      [a1, slot, parentA, ids[3]],
    );
    expect(await regenerate("2027-01-10")).toEqual({ added: 0, removed: 3 });
    expect(await dates()).toEqual(["2027-01-23"]);
  });
  it("家長／學員不能重新產生課表；自動補課表也不會超過一期四堂", async () => {
    await saturdaySchedule("2026-01-01");
    await generate("2026-12-29");
    await db.query(
      `INSERT INTO public.student_class_schedules(student_id,weekday,start_time,end_time,effective_from) VALUES($1,0,'15:00','16:00','2026-01-01')`,
      [a1],
    );
    await claims(parentA);
    await rejected(
      "SELECT public.admin_regenerate_class_sessions($1,'2027-01-10')",
      [a1],
      "僅限管理員操作",
    );
    expect(await generate("2027-01-10")).toBe(0);
    expect(await dates()).toHaveLength(4);
  });
  it("家長／學員只能為已綁定學生產生課表，也不能直接改課表", async () => {
    await saturdaySchedule("2026-01-01");
    await claims(parentB);
    await rejected("SELECT public.generate_class_sessions($1, current_date)", [a1], "已綁定學生");
    await claims(parentA);
    await db.query("SELECT public.generate_class_sessions($1, current_date)", [a1]);
    await db.exec("SET LOCAL ROLE authenticated");
    expect((await db.query("SELECT id FROM public.class_sessions")).rows.length).toBeGreaterThan(0);
    await rejected("UPDATE public.class_sessions SET status='attended'", [], "permission denied");
    await claims(parentB);
    expect((await db.query("SELECT id FROM public.class_sessions")).rows).toHaveLength(0);
  });
});

describe("網站請假", () => {
  it("上課前超過 2 小時可請假，直接成立且不扣堂", async () => {
    const id = await sessionIn(3);
    await claims(parentA);
    await db.query("SELECT public.request_class_leave($1,$2)", [id, "生病"]);
    expect(await status(id)).toBe("leave_approved");
    expect(await balance()).toBe(0);
  });
  it("上課前 2 小時內與已開始的課不能請假", async () => {
    const soon = await sessionIn(1);
    await claims(parentA);
    await rejected("SELECT public.request_class_leave($1,'')", [soon], "請假截止時間");
    expect(await status(soon)).toBe("scheduled");
  });
  it("已開始或已結束的課不能請假", async () => {
    await db.query(`INSERT INTO public.class_sessions(id,student_id,class_date,start_time,end_time)
      VALUES('40000000-0000-0000-0000-000000000001','${a1}',(now() AT TIME ZONE 'Asia/Taipei')::date - 1,'14:00','15:00')`);
    await claims(parentA);
    await rejected(
      "SELECT public.request_class_leave($1,'')",
      ["40000000-0000-0000-0000-000000000001"],
      "已經開始或結束",
    );
  });
  it("重複請假會被擋下，截止前可取消請假", async () => {
    const id = await sessionIn(30);
    await claims(parentA);
    await db.query("SELECT public.request_class_leave($1,'')", [id]);
    await rejected("SELECT public.request_class_leave($1,'')", [id], "已經請假");
    await db.query("SELECT public.cancel_class_leave($1)", [id]);
    expect(await status(id)).toBe("scheduled");
  });
  it("不能替別人的學生請假", async () => {
    const id = await sessionIn(30);
    await claims(parentB);
    await rejected("SELECT public.request_class_leave($1,'')", [id], "找不到這堂課");
  });
  it("指定補哪一天的課：補課完成後該堂變為已補課並只扣一次", async () => {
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
    await rejected("SELECT public.cancel_class_leave($1)", [id], "已有補課預約");
    await claims(teacher);
    await db.query("SELECT public.admin_review_booking($1,'approve','')", [booking]);
    expect(await balance()).toBe(4);
    await db.query("SELECT public.admin_complete_booking($1,'')", [booking]);
    expect(await status(id)).toBe("makeup_completed");
    expect(await balance()).toBe(3);
    expect(
      (
        await db.query<{ booking_id: string }>(
          "SELECT booking_id FROM public.class_sessions WHERE id=$1",
          [id],
        )
      ).rows[0]?.booking_id,
    ).toBe(booking);
  });
  it("沒請假的課不能指定為補課對象", async () => {
    const id = await sessionIn(30);
    await db.exec(
      `INSERT INTO public.makeup_slots(id,slot_date,start_time,end_time,capacity) VALUES('${slot}',current_date+3,'14:00','15:00',2);`,
    );
    await claims(parentA);
    await rejected(
      "SELECT public.request_makeup_booking_for_session($1,$2,'',$3)",
      [slot, a1, id],
      "已請假的課",
    );
  });
  it("取消完成補課：還回堂數、請假的課改回已請假可重新預約，重複取消被拒絕", async () => {
    const id = await sessionIn(30);
    await db.exec(`INSERT INTO public.makeup_slots(id,slot_date,start_time,end_time,capacity) VALUES('${slot}',current_date+3,'14:00','15:00',2);
      SELECT public.admin_post_transaction('${a1}','add',4,'隔離測試');`);
    await claims(parentA);
    await db.query("SELECT public.request_class_leave($1,'家庭因素')", [id]);
    const book = async () =>
      (
        await db.query<{ id: string }>(
          "SELECT public.request_makeup_booking_for_session($1,$2,'',$3) AS id",
          [slot, a1, id],
        )
      ).rows[0]!.id;
    const booking = await book();
    await claims(teacher);
    await db.query("SELECT public.admin_review_booking($1,'approve','')", [booking]);
    await rejected(
      "SELECT public.admin_cancel_completed_booking($1,'')",
      [booking],
      "只有已完成的補課預約可以取消完成",
    );
    await db.query("SELECT public.admin_record_attendance($1,'attended','')", [booking]);
    await db.query("SELECT public.admin_complete_booking($1,'')", [booking]);
    expect(await balance()).toBe(3);
    const slotBefore = (
      await db.query(
        "SELECT slot_date,start_time,end_time,capacity,status FROM public.makeup_slots WHERE id=$1",
        [slot],
      )
    ).rows[0];

    await claims(parentA);
    await rejected(
      "SELECT public.admin_cancel_completed_booking($1,'x')",
      [booking],
      "僅限管理員操作",
    );
    await claims(teacher);
    await db.query("SELECT public.admin_cancel_completed_booking($1,'學生沒來')", [booking]);

    expect(await balance()).toBe(4);
    expect(await status(id)).toBe("leave_approved");
    const row = (
      await db.query<{
        status: string;
        admin_note: string;
        reviewed_by: string;
        reviewed: boolean;
        used: number;
        session_booking: string | null;
        attendance: number;
        note: string;
      }>(
        `SELECT b.status, b.admin_note, b.reviewed_by, b.reviewed_at IS NOT NULL AS reviewed,
           (SELECT used_classes FROM public.students WHERE id=b.student_id) AS used,
           (SELECT booking_id FROM public.class_sessions WHERE id=$2) AS session_booking,
           (SELECT count(*)::int FROM public.attendance_records WHERE booking_id=b.id) AS attendance,
           (SELECT note FROM public.class_balance_transactions WHERE booking_id=b.id AND type='reversal') AS note
         FROM public.makeup_bookings b WHERE b.id=$1`,
        [booking, id],
      )
    ).rows[0]!;
    expect(row).toMatchObject({
      status: "cancelled",
      admin_note: "學生沒來",
      reviewed_by: teacher,
      reviewed: true,
      used: 0,
      session_booking: null,
      attendance: 0,
      note: "取消完成：學生沒來",
    });
    expect(
      (
        await db.query(
          "SELECT slot_date,start_time,end_time,capacity,status FROM public.makeup_slots WHERE id=$1",
          [slot],
        )
      ).rows[0],
    ).toEqual(slotBefore);

    await rejected(
      "SELECT public.admin_cancel_completed_booking($1,'再按一次')",
      [booking],
      "只有已完成的補課預約可以取消完成",
    );
    expect(await balance()).toBe(4);

    await claims(parentA);
    expect(await book()).not.toBe(booking);
  });
  it("取消完成補課：扣堂已被撤銷過時不會再還一次", async () => {
    await db.exec(`INSERT INTO public.makeup_slots(id,slot_date,start_time,end_time,capacity) VALUES('${slot}',current_date+3,'14:00','15:00',2);
      SELECT public.admin_post_transaction('${a1}','add',4,'隔離測試');`);
    await claims(parentA);
    const booking = (
      await db.query<{ id: string }>("SELECT public.request_makeup_booking($1,$2,'') AS id", [
        slot,
        a1,
      ])
    ).rows[0]!.id;
    await claims(teacher);
    await db.query("SELECT public.admin_review_booking($1,'approve','')", [booking]);
    await db.query("SELECT public.admin_complete_booking($1,'')", [booking]);
    await db.query(
      "SELECT public.admin_reverse_transaction(id,'先手動撤銷') FROM public.class_balance_transactions WHERE booking_id=$1 AND type='makeup_completed'",
      [booking],
    );
    expect(await balance()).toBe(4);
    await db.query("SELECT public.admin_cancel_completed_booking($1,'')", [booking]);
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

describe("老師點名", () => {
  async function pastSession() {
    return (
      await db.query<{ id: string }>(
        `INSERT INTO public.class_sessions(student_id,class_date,start_time,end_time)
         VALUES($1,(now() AT TIME ZONE 'Asia/Taipei')::date,'00:00','00:01') RETURNING id`,
        [a1],
      )
    ).rows[0]!.id;
  }
  it("到課扣 1 堂並綁定該堂課，重複點名不會重複扣堂", async () => {
    await db.exec(`SELECT public.admin_post_transaction('${a1}','add',4,'隔離測試');`);
    const id = await pastSession();
    await db.query("SELECT public.admin_mark_class_attendance($1,'attended','')", [id]);
    expect(await status(id)).toBe("attended");
    expect(await balance()).toBe(3);
    await rejected("SELECT public.admin_mark_class_attendance($1,'attended','')", [id], "已經點名");
    expect(await balance()).toBe(3);
    expect(
      (
        await db.query(
          "SELECT 1 FROM public.class_balance_transactions WHERE session_id=$1 AND type='regular_deduction' AND amount=-1",
          [id],
        )
      ).rows,
    ).toHaveLength(1);
  });
  it("未到只留紀錄不扣堂", async () => {
    await db.exec(`SELECT public.admin_post_transaction('${a1}','add',4,'隔離測試');`);
    const id = await pastSession();
    await db.query("SELECT public.admin_mark_class_attendance($1,'absent','')", [id]);
    expect(await status(id)).toBe("absent");
    expect(await balance()).toBe(4);
  });
  it("還沒到上課日不能點名；家長／學員不能點名或取消課", async () => {
    const future = await sessionIn(30);
    await rejected(
      "SELECT public.admin_mark_class_attendance($1,'attended','')",
      [future],
      "還沒到上課日",
    );
    await claims(parentA);
    await rejected(
      "SELECT public.admin_mark_class_attendance($1,'attended','')",
      [future],
      "僅限管理員",
    );
    await rejected("SELECT public.admin_cancel_class_session($1,'')", [future], "僅限管理員");
  });
  it("老師可取消單堂、調整單堂時間", async () => {
    const id = await sessionIn(30);
    await db.query("SELECT public.admin_reschedule_class_session($1,'09:00','10:00','B 教室')", [
      id,
    ]);
    expect(
      (
        await db.query<{ t: string }>(
          "SELECT to_char(start_time,'HH24:MI') AS t FROM public.class_sessions WHERE id=$1",
          [id],
        )
      ).rows[0]?.t,
    ).toBe("09:00");
    await db.query("SELECT public.admin_cancel_class_session($1,'國定假日')", [id]);
    expect(await status(id)).toBe("cancelled");
    expect(await balance()).toBe(0);
  });
});

describe("收費方案：月費／季費", () => {
  const plan = (student: string, value: string) =>
    db.query("UPDATE public.students SET plan=$2 WHERE id=$1", [student, value]);
  /** Puts the student back in a period that ended long ago, so the next check starts a new one. */
  const expire = (student: string) =>
    db.query("UPDATE public.students SET plan_period_start='2000-01-01' WHERE id=$1", [student]);
  const renew = async () =>
    (await db.query<{ n: number }>("SELECT public.renew_due_periods() AS n")).rows[0]!.n;
  const balanceOf = async (student: string) =>
    (
      await db.query<{ balance: number }>("SELECT balance FROM public.students WHERE id=$1", [
        student,
      ])
    ).rows[0]?.balance;

  it("季費一季最多產生前十二個課日；月費仍是每月四堂", async () => {
    // 2026 年第 2 季的週六共 13 個：4/4 … 6/27
    await plan(a1, "quarterly");
    await saturdaySchedule("2026-01-01");
    expect(await generate("2026-05-01")).toBe(12);
    const all = await dates();
    expect(all).toHaveLength(12);
    expect(all[0]).toBe("2026-04-04");
    expect(all[11]).toBe("2026-06-20");
    expect(await generate("2026-06-01")).toBe(0);

    await db.query(
      `INSERT INTO public.student_class_schedules(student_id,weekday,start_time,end_time,effective_from) VALUES($1,6,'10:00','11:00','2026-01-01')`,
      [b1],
    );
    expect(await generate("2026-05-01", b1)).toBe(4);
    expect(await dates(b1)).toEqual(["2026-05-02", "2026-05-09", "2026-05-16", "2026-05-23"]);
  });
  it("季中加入只產生生效日之後的課日，上限仍是十二堂", async () => {
    await plan(a1, "quarterly");
    await saturdaySchedule("2026-05-10");
    expect(await generate("2026-04-01")).toBe(7);
    expect((await dates())[0]).toBe("2026-05-16");
  });
  it("季費多組固定時間合併計算，仍只取十二個課日", async () => {
    await plan(a1, "quarterly");
    await saturdaySchedule("2026-01-01");
    await db.query(
      `INSERT INTO public.student_class_schedules(student_id,weekday,start_time,end_time,effective_from) VALUES($1,0,'10:00','11:00','2026-01-01')`,
      [a1],
    );
    expect(await generate("2026-04-01")).toBe(12);
    // 這一季從 3/29（週日）開始：3/29、4/4、4/5 … 依日期取十二個
    expect((await dates())[0]).toBe("2026-03-29");
    expect((await dates()).at(-1)).toBe("2026-05-09");
  });
  const period = async (planName: string, day: string) =>
    (
      await db.query<{ s: string; e: string }>(
        "SELECT to_char(public.plan_period_start($1::public.billing_plan,$2::date),'YYYY-MM-DD') AS s, to_char(public.plan_period_end($1::public.billing_plan,$2::date),'YYYY-MM-DD') AS e",
        [planName, day],
      )
    ).rows.map((row) => [row.s, row.e])[0];

  it("月費一期是 29 號到下個月 28 號；季費一季是三期", async () => {
    expect(await period("monthly", "2026-12-28")).toEqual(["2026-11-29", "2026-12-28"]);
    expect(await period("monthly", "2026-12-29")).toEqual(["2026-12-29", "2027-01-28"]);
    expect(await period("quarterly", "2026-12-28")).toEqual(["2026-09-29", "2026-12-28"]);
    expect(await period("quarterly", "2026-12-29")).toEqual(["2026-12-29", "2027-03-28"]);
    expect(await period("quarterly", "2027-03-29")).toEqual(["2027-03-29", "2027-06-28"]);
  });
  it("2 月沒有 29 號：上一期到 2/28，下一期從 3/1 起；閏年從 2/29 起", async () => {
    expect(await period("monthly", "2027-02-28")).toEqual(["2027-01-29", "2027-02-28"]);
    expect(await period("monthly", "2027-03-01")).toEqual(["2027-03-01", "2027-03-28"]);
    expect(await period("monthly", "2027-03-29")).toEqual(["2027-03-29", "2027-04-28"]);
    expect(await period("monthly", "2028-02-29")).toEqual(["2028-02-29", "2028-03-28"]);
  });
  it("週期不重疊、不漏日（2026–2029 每一天）", async () => {
    const bad = await db.query<{ n: number }>(`
      SELECT count(*)::int AS n
      FROM generate_series('2026-01-01'::timestamp, '2029-12-30'::timestamp, interval '1 day') g(t)
      CROSS JOIN (VALUES ('monthly'::public.billing_plan), ('quarterly'::public.billing_plan)) p(plan)
      CROSS JOIN LATERAL (SELECT g.t::date AS d,
        public.plan_period_start(p.plan, g.t::date) AS s, public.plan_period_end(p.plan, g.t::date) AS e,
        public.plan_period_start(p.plan, g.t::date + 1) AS ns, public.plan_period_end(p.plan, g.t::date + 1) AS ne) x
      WHERE NOT (x.s <= x.d AND x.d <= x.e)
         OR (x.d = x.e AND x.ns <> x.d + 1)
         OR (x.d < x.e AND (x.ns <> x.s OR x.ne <> x.e))`);
    expect(bad.rows[0]!.n).toBe(0);
  });
  it("月費 12/29–1/28 這期產生 1/2、1/9、1/16、1/23；1/30 屬於下一期", async () => {
    await saturdaySchedule("2026-01-01");
    expect(await generate("2026-12-29")).toBe(4);
    expect(await dates()).toEqual(["2027-01-02", "2027-01-09", "2027-01-16", "2027-01-23"]);
    expect(await generate("2027-01-28")).toBe(0);
    // 1/29–2/28 有五個週六（1/30、2/6、2/13、2/20、2/27），只取前四個
    expect(await generate("2027-01-29")).toBe(4);
    expect((await dates()).slice(4)).toEqual([
      "2027-01-30",
      "2027-02-06",
      "2027-02-13",
      "2027-02-20",
    ]);
  });
  it("3/1 的課屬於 3/1–3/28 這期，不屬於到 2/28 為止的上一期", async () => {
    // 2027/3/1 是週一
    await db.query(
      `INSERT INTO public.student_class_schedules(student_id,weekday,start_time,end_time,effective_from) VALUES($1,1,'10:00','11:00','2026-01-01')`,
      [a1],
    );
    expect(await generate("2027-02-28")).toBe(4);
    expect(await dates()).toEqual(["2027-02-01", "2027-02-08", "2027-02-15", "2027-02-22"]);
    expect(await generate("2027-03-01")).toBe(4);
    expect((await dates()).slice(4)).toEqual([
      "2027-03-01",
      "2027-03-08",
      "2027-03-15",
      "2027-03-22",
    ]);
  });
  it("季費 12/29–3/28 這季最多產生十二堂", async () => {
    // 這一季的週六共 13 個：1/2 … 3/27
    await plan(a1, "quarterly");
    await saturdaySchedule("2026-01-01");
    expect(await generate("2027-02-10")).toBe(12);
    const all = await dates();
    expect(all[0]).toBe("2027-01-02");
    expect(all[11]).toBe("2027-03-20");
  });
  it("期中加入只產生生效日之後的課日", async () => {
    await saturdaySchedule("2027-01-10");
    expect(await generate("2026-12-29")).toBe(2);
    expect(await dates()).toEqual(["2027-01-16", "2027-01-23"]);
  });
  it("既有學生換算到新週期：12/1 起的月費視為 11/29 這期，下一次更新在 12/29", async () => {
    expect(await period("monthly", "2026-12-01")).toEqual(["2026-11-29", "2026-12-28"]);
    expect(await period("quarterly", "2026-10-01")).toEqual(["2026-09-29", "2026-12-28"]);
  });
  it("月費新的一期：剩餘堂數回到 4 堂、上期沒上完的歸零，並留下紀錄；同一期不重複更新", async () => {
    await db.exec(`SELECT public.admin_post_transaction('${a1}','add',7,'隔離測試');`);
    await expire(a1);
    expect(await renew()).toBe(1);
    expect(await balanceOf(a1)).toBe(4);
    expect(await balanceOf(b1)).toBe(0);
    const txn = (
      await db.query<{ amount: number; balance_after: number }>(
        "SELECT amount, balance_after FROM public.class_balance_transactions WHERE student_id=$1 AND type='period_renewal'",
        [a1],
      )
    ).rows;
    expect(txn).toEqual([{ amount: -3, balance_after: 4 }]);
    expect(await renew()).toBe(0);
    expect(await balanceOf(a1)).toBe(4);
  });
  it("季費新的一季：剩餘堂數回到 12 堂，並產生當季課表", async () => {
    await plan(a1, "quarterly");
    await saturdaySchedule("2020-01-01");
    await expire(a1);
    expect(await renew()).toBe(1);
    expect(await balanceOf(a1)).toBe(12);
    expect(await dates()).toHaveLength(12);
  });
  it("新學生加入時發放本期堂數：月費 4 堂、季費 12 堂，同一期不再重複發放", async () => {
    // 新增學生走的流程：先建立學生（期別已標記為本期，餘額仍是 0），再以 add 異動發放本期堂數。
    const c1 = "20000000-0000-0000-0000-000000000005";
    const d1 = "20000000-0000-0000-0000-000000000006";
    await db.query(
      `INSERT INTO public.students(id,name,plan,created_by) VALUES($1,'隔離測試 C1','monthly',$2),($3,'隔離測試 D1','quarterly',$2)`,
      [c1, teacher, d1],
    );
    expect(await balanceOf(c1)).toBe(0);
    expect(await balanceOf(d1)).toBe(0);
    await db.query(
      `SELECT public.admin_post_transaction($1,'add',4,'新學生加入：本期月費堂數 4 堂')`,
      [c1],
    );
    await db.query(
      `SELECT public.admin_post_transaction($1,'add',12,'新學生加入：本期季費堂數 12 堂')`,
      [d1],
    );
    expect(await balanceOf(c1)).toBe(4);
    expect(await balanceOf(d1)).toBe(12);
    const txns = (
      await db.query<{ student_id: string; type: string; amount: number; balance_after: number }>(
        `SELECT student_id, type, amount, balance_after FROM public.class_balance_transactions
         WHERE student_id IN ($1,$2) AND type='add' ORDER BY student_id`,
        [c1, d1],
      )
    ).rows;
    expect(txns).toEqual([
      { student_id: c1, type: "add", amount: 4, balance_after: 4 },
      { student_id: d1, type: "add", amount: 12, balance_after: 12 },
    ]);
    // 期別已經是本期，更新不會再發放一次。
    expect(await renew()).toBe(0);
    expect(await balanceOf(c1)).toBe(4);
    expect(await balanceOf(d1)).toBe(12);
  });
  it("更改方案不會立刻變動剩餘堂數；停用的學生不更新", async () => {
    await db.exec(`SELECT public.admin_post_transaction('${a1}','add',2,'隔離測試');`);
    await plan(a1, "quarterly");
    expect(await renew()).toBe(0);
    expect(await balanceOf(a1)).toBe(2);
    await expire(a1);
    await db.query("UPDATE public.students SET is_active=false WHERE id=$1", [a1]);
    expect(await renew()).toBe(0);
    expect(await balanceOf(a1)).toBe(2);
  });
  it("家長／學員開啟頁面只會更新自己綁定的學生；非密碼登入不會更新", async () => {
    await expire(a1);
    await expire(b1);
    await claims(parentA, "otp");
    expect(await renew()).toBe(0);
    await claims(parentA);
    expect(await renew()).toBe(1);
    expect(await balanceOf(a1)).toBe(4);
    expect(await balanceOf(b1)).toBe(0);
  });
  it("家長／學員不能自行更改方案；老師可以", async () => {
    await claims(parentA);
    await db.exec("SET LOCAL ROLE authenticated");
    expect(
      (await db.query("UPDATE public.students SET plan='quarterly' WHERE id=$1", [a1]))
        .affectedRows,
    ).toBe(0);
    await rejected(
      "UPDATE public.students SET plan_period_start='2000-01-01' WHERE id=$1",
      [a1],
      "permission denied",
    );
    await claims(teacher);
    expect(
      (await db.query("UPDATE public.students SET plan='quarterly' WHERE id=$1", [a1]))
        .affectedRows,
    ).toBe(1);
    await db.exec("RESET ROLE");
  });
});

describe("完整刪除", () => {
  const one = async <T>(sql: string, params: unknown[] = []) =>
    (await db.query<T>(sql, params)).rows[0]!;
  const count = async (sql: string, params: unknown[] = []) =>
    (await one<{ n: number }>(`SELECT count(*)::int AS n FROM ${sql}`, params)).n;
  async function todaySession() {
    return (
      await one<{ id: string }>(
        `INSERT INTO public.class_sessions(student_id,class_date,start_time,end_time)
         VALUES($1,(now() AT TIME ZONE 'Asia/Taipei')::date,'00:00','00:01') RETURNING id`,
        [a1],
      )
    ).id;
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
      await one<{ id: string }>(
        "SELECT public.request_makeup_booking_for_session($1,$2,'',$3) AS id",
        [slot, a1, id],
      )
    ).id;
    await claims(teacher);
    return { id, booking };
  }
  async function complete(booking: string) {
    await db.query("SELECT public.admin_review_booking($1,'approve','')", [booking]);
    await db.query("SELECT public.admin_record_attendance($1,'attended','')", [booking]);
    await db.query("SELECT public.admin_complete_booking($1,'')", [booking]);
  }

  it("刪除學生：課表、預約、出席、固定時間、綁定都刪掉；堂數紀錄留著但解除連結；帳號不動", async () => {
    await db.exec(`SELECT public.admin_post_transaction('${a1}','add',4,'隔離測試');`);
    await saturdaySchedule("2026-01-01");
    const attended = await todaySession();
    await db.query("SELECT public.admin_mark_class_attendance($1,'attended','')", [attended]);
    const { booking } = await leaveAndBook();
    await complete(booking);
    // The other family's phone is also linked to a1, so it keeps a student after the delete.
    await db.exec(`INSERT INTO public.parent_student_links(student_id,parent_phone) VALUES('${a1}','886900000002');
      INSERT INTO public.parent_invitation_codes(parent_phone,code_hash,created_by) VALUES
        ('886900000001','${"c".repeat(64)}','${teacher}'),('886900000002','${"d".repeat(64)}','${teacher}');`);
    const ledger = await count("public.class_balance_transactions WHERE student_id=$1", [a1]);
    expect(ledger).toBeGreaterThanOrEqual(3);
    const total = await count("public.class_balance_transactions");

    await claims(parentA);
    await rejected("SELECT public.admin_delete_student($1,'')", [a1], "僅限管理員操作");
    await claims(teacher);
    await db.query("SELECT public.admin_delete_student($1,'退班')", [a1]);

    for (const table of [
      "students WHERE id=$1",
      "parent_student_links WHERE student_id=$1",
      "class_sessions WHERE student_id=$1",
      "makeup_bookings WHERE student_id=$1",
      "attendance_records WHERE student_id=$1",
      "student_class_schedules WHERE student_id=$1",
      "class_balance_transactions WHERE student_id=$1",
    ]) {
      expect(await count(`public.${table}`, [a1]), table).toBe(0);
    }
    // Every entry is still there; only the links are gone.
    expect(await count("public.class_balance_transactions")).toBe(total);
    expect(
      await count(
        "public.class_balance_transactions WHERE student_id IS NULL AND booking_id IS NULL AND session_id IS NULL",
      ),
    ).toBe(ledger);
    expect(
      await one(
        `SELECT (SELECT count(*)::int FROM auth.users WHERE id=$1) AS users,
           (SELECT count(*)::int FROM public.profiles WHERE id=$1) AS profiles,
           (SELECT status FROM public.parent_account_access WHERE user_id=$1) AS access,
           (SELECT booked_count FROM public.makeup_slots WHERE id=$2) AS booked,
           (SELECT count(*)::int FROM public.students WHERE id=$3) AS other_student,
           (SELECT revoked_at IS NOT NULL FROM public.parent_invitation_codes WHERE code_hash=$4) AS revoked_alone,
           (SELECT revoked_at IS NOT NULL FROM public.parent_invitation_codes WHERE code_hash=$5) AS revoked_other`,
        [parentA, slot, b1, "c".repeat(64), "d".repeat(64)],
      ),
    ).toEqual({
      users: 1,
      profiles: 1,
      access: "active",
      booked: 0,
      other_student: 1,
      revoked_alone: true,
      revoked_other: false,
    });
    await rejected("SELECT public.admin_delete_student($1,'')", [a1], "找不到這位學生");
  });

  it("堂數紀錄仍然不能直接修改或刪除，即使只是清掉連結", async () => {
    await db.exec(`SELECT public.admin_post_transaction('${a1}','add',4,'隔離測試');`);
    await rejected(
      "UPDATE public.class_balance_transactions SET student_id=NULL WHERE student_id=$1",
      [a1],
      "不可修改或刪除",
    );
    await rejected(
      "DELETE FROM public.class_balance_transactions WHERE student_id=$1",
      [a1],
      "不可修改或刪除",
    );
  });

  it("刪除已到課的課：還回 1 堂，到課紀錄留著但解除連結；第二次刪除找不到", async () => {
    await db.exec(`SELECT public.admin_post_transaction('${a1}','add',4,'隔離測試');`);
    const id = await todaySession();
    await db.query("SELECT public.admin_mark_class_attendance($1,'attended','')", [id]);
    expect(await balance()).toBe(3);
    await claims(parentA);
    await rejected("SELECT public.admin_delete_class_session($1,'')", [id], "僅限管理員操作");
    await claims(teacher);
    await db.query("SELECT public.admin_delete_class_session($1,'排錯日期')", [id]);

    expect(await status(id)).toBeUndefined();
    expect(await balance()).toBe(4);
    expect(
      await one(
        `SELECT (SELECT used_classes FROM public.students WHERE id=$1) AS used,
           (SELECT count(*)::int FROM public.class_balance_transactions
             WHERE student_id=$1 AND type='regular_deduction' AND amount=-1 AND session_id IS NULL) AS kept,
           (SELECT note FROM public.class_balance_transactions WHERE student_id=$1 AND type='reversal') AS note`,
        [a1],
      ),
    ).toEqual({ used: 0, kept: 1, note: "課堂已刪除：排錯日期" });
    await rejected("SELECT public.admin_delete_class_session($1,'')", [id], "找不到這堂課");
    expect(await balance()).toBe(4);
  });

  it("刪除已補課完成的課：還回 1 堂、出席紀錄刪掉、預約改為已取消但保留", async () => {
    await db.exec(`SELECT public.admin_post_transaction('${a1}','add',4,'隔離測試');`);
    const { id, booking } = await leaveAndBook();
    await complete(booking);
    expect(await status(id)).toBe("makeup_completed");
    expect(await balance()).toBe(3);

    await db.query("SELECT public.admin_delete_class_session($1,'')", [id]);
    expect(await status(id)).toBeUndefined();
    expect(await balance()).toBe(4);
    expect(
      await one(
        `SELECT b.status, b.makeup_for_session_id AS session, b.admin_note,
           (SELECT count(*)::int FROM public.attendance_records WHERE booking_id=b.id) AS attendance,
           (SELECT count(*)::int FROM public.class_balance_transactions WHERE booking_id=b.id AND type='reversal') AS reversals,
           (SELECT used_classes FROM public.students WHERE id=b.student_id) AS used
         FROM public.makeup_bookings b WHERE b.id=$1`,
        [booking],
      ),
    ).toEqual({
      status: "cancelled",
      session: null,
      admin_note: "課堂已刪除",
      attendance: 0,
      reversals: 1,
      used: 0,
    });
  });

  it("已排課、已取消的課直接刪除，不動堂數", async () => {
    await db.exec(`SELECT public.admin_post_transaction('${a1}','add',4,'隔離測試');`);
    const scheduled = await sessionIn(30);
    const cancelled = await todaySession();
    await db.query("SELECT public.admin_cancel_class_session($1,'')", [cancelled]);
    const entries = await count("public.class_balance_transactions");
    await db.query("SELECT public.admin_delete_class_session($1,'')", [scheduled]);
    await db.query("SELECT public.admin_delete_class_session($1,'')", [cancelled]);
    expect(await count("public.class_sessions WHERE student_id=$1", [a1])).toBe(0);
    expect(await balance()).toBe(4);
    expect(await count("public.class_balance_transactions")).toBe(entries);
  });

  it("刪除請假的課時，待審核／已核准的補課預約一併取消並釋出名額", async () => {
    const { id, booking } = await leaveAndBook();
    expect(
      (
        await one<{ n: number }>("SELECT booked_count AS n FROM public.makeup_slots WHERE id=$1", [
          slot,
        ])
      ).n,
    ).toBe(1);
    await db.query("SELECT public.admin_delete_class_session($1,'停課')", [id]);
    expect(await status(id)).toBeUndefined();
    expect(
      await one(
        `SELECT b.status, b.admin_note, b.reviewed_by, b.makeup_for_session_id AS session,
           (SELECT booked_count FROM public.makeup_slots WHERE id=b.slot_id) AS booked
         FROM public.makeup_bookings b WHERE b.id=$1`,
        [booking],
      ),
    ).toEqual({
      status: "cancelled",
      admin_note: "課堂已刪除：停課",
      reviewed_by: teacher,
      session: null,
      booked: 0,
    });
  });
});
