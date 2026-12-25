// @vitest-environment node
import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  capCountsByBalance,
  periodBounds,
  periodBoundsForMonth,
  periodClassCounts,
  type SessionStatus,
} from "@/lib/class-calendar";

// All fixtures live only in embedded in-memory PostgreSQL. Never connects to Lovable Cloud.
let db: PGlite;
const teacher = "10000000-0000-0000-0000-000000000003";
const a1 = "20000000-0000-0000-0000-000000000001";
const b1 = "20000000-0000-0000-0000-000000000003";

type SessionRow = { class_date: string; status: SessionStatus };

/** One class for the student on the given date, with the given status. */
async function seedSession(date: string, status: SessionStatus, student = a1) {
  await db.query(
    `INSERT INTO public.class_sessions(student_id,class_date,start_time,end_time,status)
     VALUES($1,$2,'14:00','15:00',$3::public.class_session_status)`,
    [student, date, status],
  );
}

/** The rows the page's sessionsRangeQuery would return for the date range. */
async function sessionsInRange(student: string, start: string, end: string): Promise<SessionRow[]> {
  return (
    await db.query<SessionRow>(
      `SELECT to_char(class_date,'YYYY-MM-DD') AS class_date, status::text AS status
       FROM public.class_sessions
       WHERE student_id=$1 AND class_date >= $2 AND class_date <= $3 ORDER BY class_date`,
      [student, start, end],
    )
  ).rows;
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
});
afterEach(async () => {
  await db.exec("ROLLBACK");
});
afterAll(async () => {
  await db.close();
});

describe("老師頁堂數：顯示本期堂數，和家長頁算出來的一樣", () => {
  it("小黑（月費）本期 11/29–12/28：老師頁和家長頁都算出 4 用 0 剩", async () => {
    // 2026-12-25 當天所在的本期，和家長頁看 2026 年 12 月是同一期。
    const teacherBounds = periodBounds("monthly", "2026-12-25");
    const parentBounds = periodBoundsForMonth("monthly", "2026-12");
    expect(teacherBounds).toEqual(parentBounds);
    expect(teacherBounds).toEqual({ start: "2026-11-29", end: "2026-12-28" });

    await seedSession("2026-12-05", "attended");
    await seedSession("2026-12-12", "attended");
    await seedSession("2026-12-19", "attended");
    await seedSession("2026-12-26", "makeup_completed");
    // 在期內但不算已用：請假、未到、停課。
    await seedSession("2026-11-29", "leave_approved");
    await seedSession("2026-12-28", "absent");
    await seedSession("2026-12-06", "cancelled");
    // 在期外：上一期和下一期的到課都不算。
    await seedSession("2026-11-28", "attended");
    await seedSession("2026-12-29", "attended");

    const teacherCounts = periodClassCounts(
      "monthly",
      await sessionsInRange(a1, teacherBounds.start, teacherBounds.end),
      teacherBounds,
    );
    const parentCounts = periodClassCounts(
      "monthly",
      await sessionsInRange(a1, parentBounds.start, parentBounds.end),
      parentBounds,
    );
    expect(teacherCounts).toEqual({
      start: "2026-11-29",
      end: "2026-12-28",
      total: 4,
      used: 4,
      remaining: 0,
      // 6 堂排定：4 堂已用＋請假 1 堂＋未到 1 堂（停課那堂不算）。
      scheduled: 6,
    });
    expect(parentCounts).toEqual(teacherCounts);

    // 小黑回報的落差：帳面總數是 3 剩 1 用（測試時手動加了 4 堂），但本期實際用了 4 堂。
    // 老師頁顯示本期堂數，所以必須是 0 剩 4 用，不能跟著帳面總數走。
    await db.query("UPDATE public.students SET balance=3, used_classes=1 WHERE id=$1", [a1]);
    const stored = (
      await db.query<{ balance: number; used_classes: number }>(
        "SELECT balance, used_classes FROM public.students WHERE id=$1",
        [a1],
      )
    ).rows[0]!;
    expect(stored).toEqual({ balance: 3, used_classes: 1 });
    expect(teacherCounts.remaining).toBe(0);
    expect(teacherCounts.used).toBe(4);
  });

  it("季費學生本季 12/29–3/28：老師頁和家長頁都算出 2 用 10 剩", async () => {
    // 2027-01-15 當天所在的本季，和家長頁看 2027 年 1 月是同一季。
    const teacherBounds = periodBounds("quarterly", "2027-01-15");
    const parentBounds = periodBoundsForMonth("quarterly", "2027-01");
    expect(teacherBounds).toEqual(parentBounds);
    expect(teacherBounds).toEqual({ start: "2026-12-29", end: "2027-03-28" });

    await db.query("UPDATE public.students SET plan='quarterly' WHERE id=$1", [b1]);
    await seedSession("2027-01-02", "attended", b1);
    await seedSession("2027-01-09", "makeup_completed", b1);
    for (const date of [
      "2027-01-16",
      "2027-01-23",
      "2027-01-30",
      "2027-02-06",
      "2027-02-13",
      "2027-02-20",
      "2027-02-27",
      "2027-03-06",
      "2027-03-13",
      "2027-03-20",
    ]) {
      await seedSession(date, "scheduled", b1);
    }
    // 上一季和下一季的到課都不算。
    await seedSession("2026-12-28", "attended", b1);
    await seedSession("2027-03-29", "attended", b1);

    const teacherCounts = periodClassCounts(
      "quarterly",
      await sessionsInRange(b1, teacherBounds.start, teacherBounds.end),
      teacherBounds,
    );
    const parentCounts = periodClassCounts(
      "quarterly",
      await sessionsInRange(b1, parentBounds.start, parentBounds.end),
      parentBounds,
    );
    expect(teacherCounts).toEqual({
      start: "2026-12-29",
      end: "2027-03-28",
      total: 12,
      used: 2,
      remaining: 10,
      scheduled: 12,
    });
    expect(parentCounts).toEqual(teacherCounts);
  });

  it("顯示的剩餘堂數不超過帳面餘額：本期剩餘以帳面餘額為上限", async () => {
    // 回報的案例：季費測試學生本季 9/29–12/28，一堂都還沒上（本期剩 12），但帳面餘額是 0
    // （建學生時是 0 堂、還沒加過堂），所以顯示必須是 0 剩 0 用，而不是 12 剩。
    const thisQuarter = periodBounds("quarterly", "2026-12-25");
    expect(thisQuarter).toEqual({ start: "2026-09-29", end: "2026-12-28" });
    const thisQuarterCounts = periodClassCounts(
      "quarterly",
      await sessionsInRange(b1, thisQuarter.start, thisQuarter.end),
      thisQuarter,
    );
    expect(thisQuarterCounts).toEqual({
      start: "2026-09-29",
      end: "2026-12-28",
      total: 12,
      used: 0,
      remaining: 12,
      scheduled: 0,
    });
    expect(capCountsByBalance(thisQuarterCounts, 0)).toEqual({
      ...thisQuarterCounts,
      remaining: 0,
    });

    // 小黑 12 月：本期 4 堂都用完了（本期剩 0），帳面餘額 3 堂，顯示仍是 0 剩 4 用。
    const decBounds = periodBounds("monthly", "2026-12-25");
    await seedSession("2026-12-05", "attended");
    await seedSession("2026-12-12", "attended");
    await seedSession("2026-12-19", "attended");
    await seedSession("2026-12-26", "makeup_completed");
    const decCounts = periodClassCounts(
      "monthly",
      await sessionsInRange(a1, decBounds.start, decBounds.end),
      decBounds,
    );
    expect(decCounts).toEqual({
      start: "2026-11-29",
      end: "2026-12-28",
      total: 4,
      used: 4,
      remaining: 0,
      scheduled: 4,
    });
    expect(capCountsByBalance(decCounts, 3)).toEqual({ ...decCounts, remaining: 0 });

    // 1 月：只用 1 堂（本期剩 3），帳面餘額 3 堂，顯示 3 剩 1 用，上限沒有扣掉任何一堂。
    const janBounds = periodBounds("monthly", "2027-01-15");
    await seedSession("2027-01-02", "attended");
    const janCounts = periodClassCounts(
      "monthly",
      await sessionsInRange(a1, janBounds.start, janBounds.end),
      janBounds,
    );
    expect(janCounts).toEqual({
      start: "2026-12-29",
      end: "2027-01-28",
      total: 4,
      used: 1,
      remaining: 3,
      scheduled: 1,
    });
    expect(capCountsByBalance(janCounts, 3)).toEqual({ ...janCounts, remaining: 3 });

    // 季費本季 12/29–3/28：用了 2 堂（本期剩 10），帳面餘額 0 堂，顯示 0 剩 2 用。
    await db.query("UPDATE public.students SET plan='quarterly' WHERE id=$1", [b1]);
    const nextQuarter = periodBounds("quarterly", "2027-01-15");
    await seedSession("2027-01-02", "attended", b1);
    await seedSession("2027-01-09", "makeup_completed", b1);
    const nextQuarterCounts = periodClassCounts(
      "quarterly",
      await sessionsInRange(b1, nextQuarter.start, nextQuarter.end),
      nextQuarter,
    );
    expect(nextQuarterCounts).toEqual({
      start: "2026-12-29",
      end: "2027-03-28",
      total: 12,
      used: 2,
      remaining: 10,
      scheduled: 2,
    });
    expect(capCountsByBalance(nextQuarterCounts, 0)).toEqual({
      ...nextQuarterCounts,
      remaining: 0,
    });
  });

  it("2 月沒有 29 號：老師頁 3 月初的本期和家長頁看 3 月是同一期 3/1–3/28", () => {
    expect(periodBounds("monthly", "2027-03-05")).toEqual({
      start: "2027-03-01",
      end: "2027-03-28",
    });
    expect(periodBounds("monthly", "2027-03-05")).toEqual(
      periodBoundsForMonth("monthly", "2027-03"),
    );
  });

  it("學生列表：同一天，月費和季費學生各自的本期堂數，和學生頁算出來的一樣", async () => {
    // 2027-01-15 當天：月費學生的本期是 12/29–1/28，季費學生的本季是 12/29–3/28。
    // 列表每列用自己的方案算本期，所以兩列的期不同、總數不同，但都和學生頁一致。
    const monthlyBounds = periodBounds("monthly", "2027-01-15");
    const quarterlyBounds = periodBounds("quarterly", "2027-01-15");
    expect(monthlyBounds).toEqual({ start: "2026-12-29", end: "2027-01-28" });
    expect(quarterlyBounds).toEqual({ start: "2026-12-29", end: "2027-03-28" });

    await db.query("UPDATE public.students SET plan='quarterly' WHERE id=$1", [b1]);
    await seedSession("2027-01-02", "attended");
    await seedSession("2027-01-09", "makeup_completed");
    await seedSession("2027-01-02", "attended", b1);
    await seedSession("2027-01-09", "makeup_completed", b1);

    const monthlyCounts = periodClassCounts(
      "monthly",
      await sessionsInRange(a1, monthlyBounds.start, monthlyBounds.end),
      monthlyBounds,
    );
    const quarterlyCounts = periodClassCounts(
      "quarterly",
      await sessionsInRange(b1, quarterlyBounds.start, quarterlyBounds.end),
      quarterlyBounds,
    );
    // 月費 1 月：2 用 2 剩；季費本季：2 用 10 剩。列表和學生頁顯示這兩個數字才算對上。
    expect(monthlyCounts).toEqual({
      start: "2026-12-29",
      end: "2027-01-28",
      total: 4,
      used: 2,
      remaining: 2,
      scheduled: 2,
    });
    expect(quarterlyCounts).toEqual({
      start: "2026-12-29",
      end: "2027-03-28",
      total: 12,
      used: 2,
      remaining: 10,
      scheduled: 2,
    });
  });
});
