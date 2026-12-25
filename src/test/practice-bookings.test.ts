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
/** Runs as the teacher and returns the new row's id. */
async function asTeacher(sql: string, params: unknown[] = []) {
  await claims(teacher);
  return (await db.query<{ id: string }>(sql, params)).rows[0]!.id;
}
const template = (className = "入門班", active = true) =>
  asTeacher(
    "INSERT INTO public.practice_slot_templates(weekday,start_time,end_time,capacity,class_name,is_active) VALUES(5,'17:00','18:00',3,$1,$2) RETURNING id",
    [className, active],
  );
const slot = (daysAhead = 1, status = "open", templateId: string | null = null) =>
  asTeacher(
    "INSERT INTO public.practice_slots(template_id,date,start_time,end_time,capacity,class_name,status) VALUES($3,current_date+$1::int,'10:00','11:00',3,'入門班',$2) RETURNING id",
    [daysAhead, status, templateId],
  );
const BOOK = "INSERT INTO public.practice_bookings(slot_id,student_id,booking_type) VALUES($1,$2,$3) RETURNING id";
async function book(as: string, slotId: string, student: string, type = "one_off") {
  await claims(as);
  return (await db.query<{ id: string }>(BOOK, [slotId, student, type])).rows[0]!.id;
}
async function count(table: string) {
  return (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM public.${table}`)).rows[0]!.n;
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
  await db.exec(readFileSync(".lovable/tmp/practice_rebuild.sql", "utf8")); // TRIAL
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

describe("練習資料表的結構", () => {
  it("三張表都開啟 RLS，舊的練習函式與型別已移除", async () => {
    const rls = await db.query<{ relname: string; relrowsecurity: boolean }>(
      "SELECT relname, relrowsecurity FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r' AND relname LIKE 'practice_%' ORDER BY 1",
    );
    expect(rls.rows).toEqual([
      { relname: "practice_bookings", relrowsecurity: true },
      { relname: "practice_slot_templates", relrowsecurity: true },
      { relname: "practice_slots", relrowsecurity: true },
    ]);
    const leftovers = await db.query(
      `SELECT proname AS name FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname LIKE '%practice%'
       UNION ALL SELECT typname FROM pg_type WHERE typnamespace='public'::regnamespace AND typtype='e' AND typname LIKE 'practice_%'
       UNION ALL SELECT tgname FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
         WHERE NOT t.tgisinternal AND c.relname LIKE 'practice_%' AND tgname <> 'practice_slot_templates_set_updated_at'`,
    );
    expect(leftovers.rows).toEqual([]);
  });
  it("欄位與預設值符合規格", async () => {
    const cols = await db.query<{ t: string; c: string }>(
      `SELECT table_name AS t, string_agg(column_name||':'||data_type||CASE WHEN is_nullable='NO' THEN '!' ELSE '' END, ' ' ORDER BY ordinal_position) AS c
       FROM information_schema.columns WHERE table_schema='public' AND table_name LIKE 'practice_%' GROUP BY 1 ORDER BY 1`,
    );
    expect(Object.fromEntries(cols.rows.map((r) => [r.t, r.c]))).toEqual({
      practice_bookings:
        "id:uuid! slot_id:uuid! student_id:uuid! booking_type:text! status:text! booked_at:timestamp with time zone! cancelled_at:timestamp with time zone created_at:timestamp with time zone!",
      practice_slot_templates:
        "id:uuid! weekday:smallint! start_time:time without time zone! end_time:time without time zone! capacity:integer! class_name:text! location:text is_active:boolean! created_at:timestamp with time zone! updated_at:timestamp with time zone!",
      practice_slots:
        "id:uuid! template_id:uuid date:date! start_time:time without time zone! end_time:time without time zone! capacity:integer! class_name:text location:text booked_count:integer! status:text! deleted_at:timestamp with time zone created_at:timestamp with time zone!",
    });
    const t = await template();
    const s = await slot(1, "open", t);
    const b = await book(teacher, s, beginner);
    const row = (
      await db.query(
        `SELECT t.is_active, s.booked_count, s.status AS slot_status, s.deleted_at, b.booking_type, b.status, b.cancelled_at, b.booked_at IS NOT NULL AS booked
         FROM public.practice_bookings b JOIN public.practice_slots s ON s.id=b.slot_id JOIN public.practice_slot_templates t ON t.id=s.template_id WHERE b.id=$1`,
        [b],
      )
    ).rows[0];
    expect(row).toEqual({ is_active: true, booked_count: 0, slot_status: "open", deleted_at: null, booking_type: "one_off", status: "confirmed", cancelled_at: null, booked: true });
  });
  it("欄位檢查：班級三種、範本班級必填、結束晚於開始、名額 1 到 200、星期 0 到 6、狀態與種類只能是規定的值", async () => {
    await claims(teacher);
    const T = "INSERT INTO public.practice_slot_templates(weekday,start_time,end_time,capacity,class_name) VALUES($1,$2,$3,$4,$5)";
    await rejected(T, [5, "17:00", "18:00", 3, null], "class_name");
    await rejected(T, [5, "17:00", "18:00", 3, "高階班"], "check");
    await rejected(T, [5, "18:00", "17:00", 3, "入門班"], "check");
    await rejected(T, [5, "17:00", "18:00", 0, "入門班"], "check");
    await rejected(T, [5, "17:00", "18:00", 201, "入門班"], "check");
    await rejected(T, [7, "17:00", "18:00", 3, "入門班"], "check");
    const S = "INSERT INTO public.practice_slots(date,start_time,end_time,capacity,class_name,status) VALUES(current_date+1,$1,$2,$3,$4,$5)";
    await rejected(S, ["10:00", "11:00", 3, "入門班", "closed"], "check");
    await rejected(S, ["11:00", "10:00", 3, "入門班", "open"], "check");
    await rejected(S, ["10:00", "11:00", 0, "入門班", "open"], "check");
    await rejected(S, ["10:00", "11:00", 3, "高階班", "open"], "check");
    const s = await slot();
    await rejected(BOOK, [s, beginner, "weekly"], "check");
    await rejected(BOOK, [null, beginner, "one_off"], "slot_id");
    const t = await template();
    await slot(2, "open", t);
    await rejected("INSERT INTO public.practice_slots(template_id,date,start_time,end_time,capacity) VALUES($1,current_date+2,'10:00','11:00',3)", [t], "unique");
  });
});

describe("老師的權限", () => {
  it("可以新增、修改、停用範本，新增、修改、取消與軟刪除時段", async () => {
    const t = await template();
    await db.query("UPDATE public.practice_slot_templates SET capacity=5, is_active=false, location='隔離教室' WHERE id=$1", [t]);
    const s = await slot(1, "open", t);
    await db.query("UPDATE public.practice_slots SET status='full', booked_count=3 WHERE id=$1", [s]);
    await db.query("UPDATE public.practice_slots SET status='cancelled', deleted_at=now() WHERE id=$1", [s]);
    const row = (
      await db.query(
        "SELECT t.capacity, t.is_active, t.location, s.status, s.booked_count, s.deleted_at IS NOT NULL AS deleted FROM public.practice_slots s JOIN public.practice_slot_templates t ON t.id=s.template_id WHERE s.id=$1",
        [s],
      )
    ).rows[0];
    expect(row).toEqual({ capacity: 5, is_active: false, location: "隔離教室", status: "cancelled", booked_count: 3, deleted: true });
  });
  it("可以幫任何學生預約、看到所有預約、取消與恢復預約", async () => {
    const s = await slot();
    const a = await book(teacher, s, beginner);
    const b = await book(teacher, s, other, "recurring");
    expect(await count("practice_bookings")).toBe(2);
    await db.query("UPDATE public.practice_bookings SET status='cancelled', cancelled_at=now() WHERE id=$1", [a]);
    await db.query("UPDATE public.practice_bookings SET status='confirmed', cancelled_at=NULL WHERE id=$1", [a]);
    const rows = await db.query("SELECT id, booking_type, status FROM public.practice_bookings ORDER BY booking_type");
    expect(rows.rows).toEqual([
      { id: a, booking_type: "one_off", status: "confirmed" },
      { id: b, booking_type: "recurring", status: "confirmed" },
    ]);
  });
  it("範本、時段與預約都不能直接刪除", async () => {
    const t = await template();
    const s = await slot();
    const b = await book(teacher, s, beginner);
    await rejected("DELETE FROM public.practice_slot_templates WHERE id=$1", [t], "permission denied");
    await rejected("DELETE FROM public.practice_slots WHERE id=$1", [s], "permission denied");
    await rejected("DELETE FROM public.practice_bookings WHERE id=$1", [b], "permission denied");
  });
});

describe("家長／學員的權限", () => {
  it("只看得到啟用的範本，不能新增、修改或停用", async () => {
    const active = await template();
    await template("初階班", false);
    await claims(parentA);
    expect((await db.query("SELECT id FROM public.practice_slot_templates")).rows).toEqual([{ id: active }]);
    await rejected("INSERT INTO public.practice_slot_templates(weekday,start_time,end_time,capacity,class_name) VALUES(1,'17:00','18:00',3,'入門班')", [], "row-level security");
    expect((await db.query("UPDATE public.practice_slot_templates SET is_active=false WHERE id=$1", [active])).affectedRows).toBe(0);
  });
  it("只看得到開放且未刪除的時段，不能新增或修改", async () => {
    const open = await slot(1);
    await slot(2, "full");
    await slot(3, "cancelled");
    const deleted = await slot(4);
    await db.query("UPDATE public.practice_slots SET deleted_at=now() WHERE id=$1", [deleted]);
    await claims(parentA);
    expect((await db.query("SELECT id FROM public.practice_slots")).rows).toEqual([{ id: open }]);
    await rejected("INSERT INTO public.practice_slots(date,start_time,end_time,capacity) VALUES(current_date+1,'10:00','11:00',3)", [], "row-level security");
    expect((await db.query("UPDATE public.practice_slots SET booked_count=0, status='cancelled' WHERE id=$1", [open])).affectedRows).toBe(0);
  });
  it("時段額滿、取消或刪除後家長就看不到了，但自己孩子的預約還在", async () => {
    const mine = await slot(1);
    const booked = await book(parentA, mine, beginner);
    await claims(teacher);
    await db.query("UPDATE public.practice_slots SET status='full' WHERE id=$1", [mine]);
    await claims(parentA);
    expect(await count("practice_slots")).toBe(0);
    expect((await db.query("SELECT id, slot_id FROM public.practice_bookings")).rows).toEqual([{ id: booked, slot_id: mine }]);
  });
  it("幫自己的孩子預約後直接是 confirmed，單次與固定都可以，不扣堂、不動帳本與補課資料", async () => {
    const before = await money();
    const s = await slot();
    const a = await book(parentA, s, beginner);
    const b = await book(parentA, s, sibling, "recurring");
    const rows = await db.query("SELECT id, booking_type, status FROM public.practice_bookings ORDER BY booking_type");
    expect(rows.rows).toEqual([
      { id: a, booking_type: "one_off", status: "confirmed" },
      { id: b, booking_type: "recurring", status: "confirmed" },
    ]);
    expect(await money()).toEqual(before);
  });
  it("不能幫別人的孩子預約，不能預約非開放或已刪除的時段，同一時段不能重複預約", async () => {
    const s = await slot(1);
    const full = await slot(2, "full");
    const cancelled = await slot(3, "cancelled");
    const deleted = await slot(4);
    await db.query("UPDATE public.practice_slots SET deleted_at=now() WHERE id=$1", [deleted]);
    await claims(parentA);
    await rejected(BOOK, [s, other, "one_off"], "row-level security");
    await rejected(BOOK, [full, beginner, "one_off"], "row-level security");
    await rejected(BOOK, [cancelled, beginner, "one_off"], "row-level security");
    await rejected(BOOK, [deleted, beginner, "one_off"], "row-level security");
    await book(parentA, s, beginner);
    await rejected(BOOK, [s, beginner, "recurring"], "unique");
  });
  it("新增預約時不能自己指定狀態或預約時間", async () => {
    const s = await slot();
    await claims(parentA);
    await rejected("INSERT INTO public.practice_bookings(slot_id,student_id,status) VALUES($1,$2,'cancelled')", [s, beginner], "permission denied");
    await rejected("INSERT INTO public.practice_bookings(slot_id,student_id,booked_at) VALUES($1,$2,now()-interval '1 year')", [s, beginner], "permission denied");
  });
  it("只看得到自己孩子的預約", async () => {
    const s = await slot();
    const mine = await book(parentA, s, beginner);
    await book(parentB, s, other);
    await claims(parentA);
    expect((await db.query("SELECT id FROM public.practice_bookings")).rows).toEqual([{ id: mine }]);
    await claims(parentB);
    expect(await count("practice_bookings")).toBe(1);
  });
  it("可以取消自己孩子的預約，取消後可以重新預約；不能取消別人的、不能恢復、不能改其他欄位", async () => {
    const before = await money();
    const s = await slot();
    const mine = await book(parentA, s, beginner);
    const theirs = await book(parentB, s, other);
    await claims(parentA);
    const CANCEL = "UPDATE public.practice_bookings SET status='cancelled', cancelled_at=now() WHERE id=$1";
    expect((await db.query(CANCEL, [theirs])).affectedRows).toBe(0);
    expect((await db.query(CANCEL, [mine])).affectedRows).toBe(1);
    await rejected("UPDATE public.practice_bookings SET status='confirmed', cancelled_at=NULL WHERE id=$1", [mine], "row-level security");
    await rejected("UPDATE public.practice_bookings SET student_id=$2 WHERE id=$1", [mine, sibling], "permission denied");
    await rejected("UPDATE public.practice_bookings SET slot_id=$2 WHERE id=$1", [mine, s], "permission denied");
    await rejected("DELETE FROM public.practice_bookings WHERE id=$1", [mine], "permission denied");
    const again = await book(parentA, s, beginner);
    const rows = await db.query("SELECT id, status, cancelled_at IS NOT NULL AS cancelled FROM public.practice_bookings ORDER BY booked_at, status");
    expect(rows.rows).toContainEqual({ id: mine, status: "cancelled", cancelled: true });
    expect(rows.rows).toContainEqual({ id: again, status: "confirmed", cancelled: false });
    expect(rows.rows).toHaveLength(2);
    expect(await money()).toEqual(before);
  });
});

describe("其他帳號", () => {
  it("非密碼登入的家長帳號看不到範本、時段與預約，也不能預約或取消", async () => {
    await template();
    const s = await slot();
    const b = await book(parentA, s, beginner);
    await claims(parentA, "otp");
    expect([await count("practice_slot_templates"), await count("practice_slots"), await count("practice_bookings")]).toEqual([0, 0, 0]);
    await rejected(BOOK, [s, sibling, "one_off"], "row-level security");
    expect((await db.query("UPDATE public.practice_bookings SET status='cancelled' WHERE id=$1", [b])).affectedRows).toBe(0);
  });
  it("未登入的角色完全碰不到三張練習資料表", async () => {
    const s = await slot();
    await db.exec("RESET ROLE; SET LOCAL ROLE anon");
    await claims(null);
    for (const table of ["practice_slot_templates", "practice_slots", "practice_bookings"]) {
      await rejected(`SELECT * FROM public.${table}`, [], "permission denied");
    }
    await rejected(BOOK, [s, beginner, "one_off"], "permission denied");
    await rejected("UPDATE public.practice_bookings SET status='cancelled'", [], "permission denied");
  });
});

describe("練習預約與既有功能", () => {
  it("刪除學生時一併移除他的練習預約，時段與別人的預約不受影響", async () => {
    const s = await slot();
    await book(parentA, s, beginner);
    const kept = await book(parentB, s, other);
    await claims(teacher);
    await db.query("SELECT public.admin_delete_student($1,$2)", [beginner, "隔離測試"]);
    expect((await db.query("SELECT id FROM public.practice_bookings")).rows).toEqual([{ id: kept }]);
    expect(await count("practice_slots")).toBe(1);
  });
});
