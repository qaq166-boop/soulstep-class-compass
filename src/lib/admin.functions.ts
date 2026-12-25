import { createHash, randomBytes } from "node:crypto";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { ActionResult } from "./action-result";
import { findDuplicateSchedule } from "./class-calendar";
import { isAdmin, runAdminAction, safeEqual } from "./db.server";
import { normalizeTaiwanMobile } from "./format";
import { findDuplicateSlotTemplate } from "./makeup-slots";
import { grantInitialPeriodClasses } from "./period-grant";

const note = z.string().trim().max(300);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const saveStudent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        id: z.uuid().optional(),
        name: z.string().trim().min(1).max(60),
        className: z.string().trim().max(60),
        isActive: z.boolean(),
        plan: z.enum(["monthly", "quarterly"]),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const fields = {
      name: data.name,
      class_name: data.className || null,
      is_active: data.isActive,
      plan: data.plan,
    };
    const id = data.id;
    if (id) {
      return runAdminAction(supabase, userId, () =>
        supabase.from("students").update(fields).eq("id", id),
      );
    }
    // New students start with their current period's classes (monthly 4, quarterly 12).
    // Later periods are reset to the plan grant by renew_due_periods; this only covers the
    // period the student joins in, which renewal never grants because the insert trigger
    // already marks that period as started.
    return runAdminAction(supabase, userId, async () => {
      const inserted = await supabase
        .from("students")
        .insert({ ...fields, created_by: userId })
        .select("id")
        .single();
      if (inserted.error) return { error: inserted.error };
      const granted = await grantInitialPeriodClasses(supabase, inserted.data.id, data.plan);
      if (granted.error) {
        return {
          error: {
            code: "P0001",
            message: "學生已新增，但本期堂數發放失敗，請在學生頁面以「登記堂數異動」手動加堂",
          },
        };
      }
      return { error: null };
    });
  });

/** Admin-only: generate a single-use parent invitation code valid for 48 hours. */
export const createParentInvitation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ phone: z.string().trim().max(30) }).parse(d))
  .handler(async ({ data, context }) => {
    const phone = normalizeTaiwanMobile(data.phone);
    if (!phone) {
      return { ok: false as const, error: "請輸入正確的台灣手機號碼（09 開頭共 10 碼）" };
    }

    if (!(await isAdmin(context.supabase, context.userId))) {
      return { ok: false as const, error: "僅限管理員操作" };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Revoke any still-valid earlier code for this phone, so only the newest
    // code can be used. The plaintext is shown to the teacher only once, so
    // an old code that was never forwarded must not stay valid next to the
    // new one.
    const { error: revokeError } = await supabaseAdmin
      .from("parent_invitation_codes")
      .update({ revoked_at: new Date().toISOString() })
      .eq("parent_phone", phone)
      .is("used_at", null)
      .is("revoked_at", null)
      .gt("expires_at", new Date().toISOString());

    if (revokeError) {
      console.error("[parent-invitation] Revoke previous codes failed:", revokeError.message);
      return { ok: false as const, error: "邀請碼產生失敗，請稍後再試。" };
    }

    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const code = Array.from(randomBytes(10), (byte) => alphabet[byte & 31]).join("");
    const codeHash = createHash("sha256").update(code).digest("hex");

    const { error } = await supabaseAdmin.rpc("create_parent_invitation", {
      p_phone: phone,
      p_code_hash: codeHash,
      p_created_by: context.userId,
    });

    if (error) {
      console.error("[parent-invitation]", error.message);
      return {
        ok: false as const,
        error: "邀請碼產生失敗，請確認聯絡手機已登記且尚未綁定帳號",
      };
    }

    return { ok: true as const, code };
  });

/**
 * Admin-only: resets a parent's password after the teacher verifies their identity in person.
 * The new password is generated in the UI and shown to the teacher once; it is never stored
 * here. Length is checked by the database function so its message is returned verbatim.
 */
export const resetParentPassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({ phone: z.string().trim().max(30), password: z.string() }).parse(d),
  )
  .handler(async ({ data, context }): Promise<ActionResult> => {
    const phone = normalizeTaiwanMobile(data.phone);
    if (!phone) return { ok: false, error: "請輸入正確的台灣手機號碼" };
    return runAdminAction(context.supabase, context.userId, () =>
      context.supabase.rpc("admin_reset_parent_password", {
        p_phone: phone,
        p_password: data.password,
      }),
    );
  });

export const addParentLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        studentId: z.uuid(),
        phone: z.string().trim().max(30),
        relationship: z.string().trim().max(30),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<ActionResult> => {
    const { supabase, userId } = context;
    const phone = normalizeTaiwanMobile(data.phone);
    if (!phone) return { ok: false, error: "請輸入正確的台灣手機號碼（09 開頭共 10 碼）" };
    return runAdminAction(supabase, userId, () =>
      supabase.from("parent_student_links").insert({
        student_id: data.studentId,
        parent_phone: phone,
        relationship: data.relationship || null,
        created_by: userId,
      }),
    );
  });

export const updateParentLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) =>
    z
      .object({ id: z.uuid(), phone: z.string().max(30), relationship: z.string().trim().max(30) })
      .parse(data),
  )
  .handler(async ({ data, context }): Promise<ActionResult> => {
    const phone = normalizeTaiwanMobile(data.phone);
    if (!phone) return { ok: false, error: "請輸入正確的台灣手機號碼" };
    return runAdminAction(context.supabase, context.userId, () =>
      context.supabase
        .from("parent_student_links")
        .update({ parent_phone: phone, relationship: data.relationship || null })
        .eq("id", data.id),
    );
  });

export const setParentAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => z.object({ userId: z.uuid(), suspended: z.boolean() }).parse(data))
  .handler(async ({ data, context }) =>
    runAdminAction(context.supabase, context.userId, () =>
      context.supabase
        .from("parent_account_access")
        .update({ status: data.suspended ? "suspended" : "active", updated_by: context.userId })
        .eq("user_id", data.userId),
    ),
  );

export const removeParentLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.uuid() }).parse(d))
  .handler(async ({ data, context }) =>
    runAdminAction(context.supabase, context.userId, () =>
      context.supabase.from("parent_student_links").delete().eq("id", data.id),
    ),
  );
export const postTransaction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        studentId: z.uuid(),
        type: z.enum(["add", "regular_deduction", "manual_adjustment"]),
        amount: z.number().int().min(-500).max(500),
        note,
      })
      .parse(d),
  )
  .handler(async ({ data, context }) =>
    runAdminAction(context.supabase, context.userId, () =>
      context.supabase.rpc("admin_post_transaction", {
        p_student: data.studentId,
        p_type: data.type,
        p_amount: data.amount,
        p_note: data.note,
      }),
    ),
  );

export const reverseTransaction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.uuid(), note }).parse(d))
  .handler(async ({ data, context }) =>
    runAdminAction(context.supabase, context.userId, () =>
      context.supabase.rpc("admin_reverse_transaction", {
        p_transaction: data.id,
        p_note: data.note,
      }),
    ),
  );

export const saveSlot = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        id: z.uuid().optional(),
        slotDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        startTime: time,
        endTime: time,
        capacity: z.number().int().min(1).max(200),
        location: z.string().trim().max(100),
        note: z.string().trim().max(500),
        status: z.enum(["open", "closed", "cancelled"]),
        /** Which class this slot is for; null means open to every class. */
        className: z.enum(["入門班", "初階班", "進階班"]).nullable().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<ActionResult> => {
    const { supabase, userId } = context;
    if (data.endTime <= data.startTime) return { ok: false, error: "結束時間必須晚於開始時間" };
    const fields = {
      slot_date: data.slotDate,
      start_time: data.startTime,
      end_time: data.endTime,
      capacity: data.capacity,
      location: data.location || null,
      note: data.note || null,
      status: data.status,
      class_name: data.className ?? null,
    };
    const id = data.id;
    const result = await runAdminAction(supabase, userId, () =>
      id
        ? supabase.from("makeup_slots").update(fields).eq("id", id)
        : supabase.from("makeup_slots").insert({ ...fields, created_by: userId }),
    );
    if (!result.ok && result.error.startsWith("資料格式")) {
      return { ok: false, error: "名額不能少於目前已預約的人數，且結束時間必須晚於開始時間" };
    }
    return result;
  });

const className = z.enum(["入門班", "初階班", "進階班"]);

/** Creates a weekly recurring makeup slot template. Templates are never deleted, only deactivated. */
export const saveSlotTemplate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        weekday: z.number().int().min(0).max(6),
        startTime: time,
        endTime: time,
        capacity: z.number().int().min(1).max(200),
        className,
        location: z.string().trim().max(100),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<ActionResult> => {
    const { supabase, userId } = context;
    if (data.endTime <= data.startTime) return { ok: false, error: "結束時間必須晚於開始時間" };
    return runAdminAction(supabase, userId, async () => {
      // Two identical templates would generate two slots at the same time every week:
      // the generator only dedupes per template, not per time.
      const existing = await supabase
        .from("makeup_slot_templates")
        .select("weekday, start_time, end_time, class_name, location");
      if (existing.error) return { error: existing.error };
      if (
        findDuplicateSlotTemplate(existing.data, {
          weekday: data.weekday,
          start_time: data.startTime,
          end_time: data.endTime,
          class_name: data.className,
          location: data.location || null,
        })
      ) {
        return {
          error: { code: "P0001", message: "已經有相同的每週重複範本了，不需要再新增" },
        };
      }
      return supabase.from("makeup_slot_templates").insert({
        weekday: data.weekday,
        start_time: data.startTime,
        end_time: data.endTime,
        capacity: data.capacity,
        class_name: data.className,
        location: data.location || null,
        created_by: userId,
      });
    });
  });

/** Switches a makeup slot template on or off. A deactivated template generates no new slots. */
export const setSlotTemplateActive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.uuid(), isActive: z.boolean() }).parse(d))
  .handler(async ({ data, context }) =>
    runAdminAction(context.supabase, context.userId, () =>
      context.supabase
        .from("makeup_slot_templates")
        .update({ is_active: data.isActive })
        .eq("id", data.id),
    ),
  );

/** Generates bookable makeup slots from the active templates for a date range. Idempotent: pressing twice creates nothing new. */
export const generateMakeupSlots = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ from: z.iso.date(), to: z.iso.date() }).parse(d))
  .handler(
    async ({
      data,
      context,
    }): Promise<{ ok: true; generated: number } | { ok: false; error: string }> => {
      if (data.to < data.from) return { ok: false, error: "結束日期不可早於開始日期" };
      const days =
        (new Date(`${data.to}T00:00:00Z`).getTime() -
          new Date(`${data.from}T00:00:00Z`).getTime()) /
        86_400_000;
      if (days > 366) return { ok: false, error: "一次最多只能產生一年內的補課時段" };
      let generated = 0;
      const result = await runAdminAction(context.supabase, context.userId, async () => {
        const response = await context.supabase.rpc("generate_makeup_slots_from_templates", {
          p_from: data.from,
          p_to: data.to,
        });
        const count = z.number().int().nonnegative().safeParse(response.data);
        if (count.success) generated = count.data;
        return response;
      });
      return result.ok ? { ok: true, generated } : result;
    },
  );

export const reviewBooking = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({ id: z.uuid(), action: z.enum(["approve", "reject", "cancel"]), note }).parse(d),
  )
  .handler(async ({ data, context }) =>
    runAdminAction(context.supabase, context.userId, () =>
      context.supabase.rpc("admin_review_booking", {
        p_booking: data.id,
        p_action: data.action,
        p_note: data.note,
      }),
    ),
  );

export const recordAttendance = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({ id: z.uuid(), status: z.enum(["attended", "absent"]), note }).parse(d),
  )
  .handler(async ({ data, context }) =>
    runAdminAction(context.supabase, context.userId, () =>
      context.supabase.rpc("admin_record_attendance", {
        p_booking: data.id,
        p_status: data.status,
        p_note: data.note,
      }),
    ),
  );

export const completeBooking = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.uuid(), note }).parse(d))
  .handler(async ({ data, context }) =>
    runAdminAction(context.supabase, context.userId, () =>
      context.supabase.rpc("admin_complete_booking", { p_booking: data.id, p_note: data.note }),
    ),
  );

export const cancelCompletedBooking = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.uuid(), note }).parse(d))
  .handler(async ({ data, context }) =>
    runAdminAction(context.supabase, context.userId, () =>
      context.supabase.rpc("admin_cancel_completed_booking", {
        p_booking: data.id,
        p_note: data.note,
      }),
    ),
  );

/**
 * Counts what deleting a student would remove, for the delete confirmation dialog.
 * Balance history is never deleted (only unlinked), so its count is shown as "kept".
 */
export const getStudentDeleteSummary = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ studentId: z.uuid() }).parse(d))
  .handler(
    async ({
      data,
      context,
    }): Promise<
      | {
          ok: true;
          counts: {
            sessions: number;
            bookings: number;
            practiceBookings: number;
            transactions: number;
            schedules: number;
            links: number;
          };
        }
      | { ok: false; error: string }
    > => {
      const { supabase, userId } = context;
      if (!(await isAdmin(supabase, userId))) {
        return { ok: false, error: "僅限管理員操作" };
      }
      const tables = [
        "class_sessions",
        "makeup_bookings",
        "practice_bookings",
        "class_balance_transactions",
        "student_class_schedules",
        "parent_student_links",
      ] as const;
      const keys = [
        "sessions",
        "bookings",
        "practiceBookings",
        "transactions",
        "schedules",
        "links",
      ] as const;
      const results = await Promise.all(
        tables.map((table) =>
          supabase
            .from(table)
            .select("id", { count: "exact", head: true })
            .eq("student_id", data.studentId),
        ),
      );
      const counts = {
        sessions: 0,
        bookings: 0,
        practiceBookings: 0,
        transactions: 0,
        schedules: 0,
        links: 0,
      };
      for (let i = 0; i < results.length; i++) {
        const result = results[i]!;
        if (result.error) {
          console.error("[delete-summary]", result.error.message);
          return { ok: false, error: "讀取刪除摘要失敗，請稍後再試" };
        }
        counts[keys[i]!] = result.count ?? 0;
      }
      return { ok: true, counts };
    },
  );

/** Admin-only: permanently deletes a student and everything tied to them (see migration 0014). */
export const deleteStudent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.uuid(), note }).parse(d))
  .handler(async ({ data, context }) =>
    runAdminAction(context.supabase, context.userId, () =>
      context.supabase.rpc("admin_delete_student", {
        p_student: data.id,
        p_note: data.note,
      }),
    ),
  );

/** Admin-only: permanently deletes one class session (see migration 0014). */
export const deleteClassSession = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.uuid(), note }).parse(d))
  .handler(async ({ data, context }) =>
    runAdminAction(context.supabase, context.userId, () =>
      context.supabase.rpc("admin_delete_class_session", {
        p_session: data.id,
        p_note: data.note,
      }),
    ),
  );

/**
 * Admin-only: deletes one fixed class time (see migration 0020). Future classes that are still
 * scheduled, after today, and have no booking or balance record go with it; classes that already
 * have history only lose their link to the fixed time. Returns how many classes were removed.
 */
export const deleteClassSchedule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.uuid() }).parse(d))
  .handler(
    async ({
      data,
      context,
    }): Promise<{ ok: true; removed: number } | { ok: false; error: string }> => {
      let removed = 0;
      const result = await runAdminAction(context.supabase, context.userId, async () => {
        const response = await context.supabase.rpc("admin_delete_class_schedule", {
          p_schedule: data.id,
        });
        const count = z
          .object({ removed: z.number().int().nonnegative() })
          .safeParse(response.data);
        if (count.success) removed = count.data.removed;
        return response;
      });
      return result.ok ? { ok: true, removed } : result;
    },
  );

/**
 * Admin-only: soft-deletes one makeup slot (see migration 0020). The row stays so completed
 * bookings keep their date and time, and the weekly generator does not recreate that day.
 * Pending and approved bookings on the slot are cancelled together with the given reason;
 * completed bookings and their deductions are untouched. Returns how many bookings were cancelled.
 */
export const deleteMakeupSlot = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.uuid(), note }).parse(d))
  .handler(
    async ({
      data,
      context,
    }): Promise<{ ok: true; cancelled: number } | { ok: false; error: string }> => {
      let cancelled = 0;
      const result = await runAdminAction(context.supabase, context.userId, async () => {
        const response = await context.supabase.rpc("admin_delete_makeup_slot", {
          p_slot: data.id,
          p_note: data.note,
        });
        const count = z
          .object({ cancelled: z.number().int().nonnegative() })
          .safeParse(response.data);
        if (count.success) cancelled = count.data.cancelled;
        return response;
      });
      return result.ok ? { ok: true, cancelled } : result;
    },
  );

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const saveSchedule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        studentId: z.uuid(),
        weekday: z.number().int().min(0).max(6),
        startTime: time,
        endTime: time,
        location: z.string().trim().max(100),
        effectiveFrom: day,
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<ActionResult> => {
    if (data.endTime <= data.startTime) return { ok: false, error: "結束時間必須晚於開始時間" };
    return runAdminAction(context.supabase, context.userId, async () => {
      // A pure insert used to accept the exact same fixed time twice (that is how one
      // student ended up with five identical rows). A changed time is added as a new row
      // with a later effective date, so an exact match is always a mistake.
      const existing = await context.supabase
        .from("student_class_schedules")
        .select("weekday, start_time, end_time, effective_from")
        .eq("student_id", data.studentId);
      if (existing.error) return { error: existing.error };
      if (
        findDuplicateSchedule(existing.data, {
          weekday: data.weekday,
          start_time: data.startTime,
          end_time: data.endTime,
          effective_from: data.effectiveFrom,
        })
      ) {
        return {
          error: {
            code: "P0001",
            message: "這個固定上課時間已經設定過了，請先停用或刪除舊的再新增",
          },
        };
      }
      return context.supabase.from("student_class_schedules").insert({
        student_id: data.studentId,
        weekday: data.weekday,
        start_time: data.startTime,
        end_time: data.endTime,
        location: data.location || null,
        effective_from: data.effectiveFrom,
        created_by: context.userId,
      });
    });
  });

export const setScheduleActive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.uuid(), isActive: z.boolean() }).parse(d))
  .handler(async ({ data, context }) =>
    runAdminAction(context.supabase, context.userId, () =>
      context.supabase
        .from("student_class_schedules")
        .update({ is_active: data.isActive })
        .eq("id", data.id),
    ),
  );

/** Creates the classes of the billing period that contains each given day; classes that already exist are left as they are. */
/** Rebuilds one period from the fixed times that are active now; the database keeps every class that already has history. */
export const generateSessions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ studentId: z.uuid(), day: z.iso.date() }).parse(d))
  .handler(
    async ({
      data,
      context,
    }): Promise<{ ok: true; added: number; removed: number } | { ok: false; error: string }> => {
      let added = 0;
      let removed = 0;
      const result = await runAdminAction(context.supabase, context.userId, async () => {
        const response = await context.supabase.rpc("admin_regenerate_class_sessions", {
          p_student: data.studentId,
          p_day: data.day,
        });
        const counts = z
          .object({ added: z.number(), removed: z.number() })
          .safeParse(response.data);
        if (counts.success) ({ added, removed } = counts.data);
        return response;
      });
      return result.ok ? { ok: true, added, removed } : result;
    },
  );

export const markClassAttendance = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({ id: z.uuid(), status: z.enum(["attended", "absent"]), note }).parse(d),
  )
  .handler(async ({ data, context }) =>
    runAdminAction(context.supabase, context.userId, () =>
      context.supabase.rpc("admin_mark_class_attendance", {
        p_session: data.id,
        p_status: data.status,
        p_note: data.note,
      }),
    ),
  );

export const cancelClassSession = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.uuid(), note }).parse(d))
  .handler(async ({ data, context }) =>
    runAdminAction(context.supabase, context.userId, () =>
      context.supabase.rpc("admin_cancel_class_session", { p_session: data.id, p_note: data.note }),
    ),
  );

export const restoreClassSession = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.uuid() }).parse(d))
  .handler(async ({ data, context }) =>
    runAdminAction(context.supabase, context.userId, () =>
      context.supabase.rpc("admin_restore_class_session", { p_session: data.id }),
    ),
  );

export const rescheduleClassSession = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        id: z.uuid(),
        startTime: time,
        endTime: time,
        location: z.string().trim().max(100),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<ActionResult> => {
    if (data.endTime <= data.startTime) return { ok: false, error: "結束時間必須晚於開始時間" };
    return runAdminAction(context.supabase, context.userId, () =>
      context.supabase.rpc("admin_reschedule_class_session", {
        p_session: data.id,
        p_start: data.startTime,
        p_end: data.endTime,
        p_location: data.location,
      }),
    );
  });

const rule = z.number().int().min(0).max(10);

export const updateSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        makeupCompletion: rule,
        noShow: rule,
        cancellation: rule,
      })
      .parse(d),
  )
  .handler(async ({ data, context }) =>
    runAdminAction(context.supabase, context.userId, () =>
      context.supabase
        .from("app_settings")
        .update({
          makeup_completion_deduction: data.makeupCompletion,
          no_show_deduction: data.noShow,
          cancellation_deduction: data.cancellation,
          updated_by: context.userId,
        })
        .eq("id", true),
    ),
  );

export const getSetupStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const admin = await isAdmin(context.supabase, context.userId);
    const { data: exists } = await context.supabase.rpc("admin_exists");
    const code = process.env["ADMIN_SETUP_CODE"];
    return {
      isAdmin: admin,
      adminExists: exists === true,
      codeConfigured: typeof code === "string" && code.length >= 12,
    };
  });

/** One-time: the first admin is created by a signed-in email account that knows the setup code. */
export const claimFirstAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ code: z.string().min(1).max(200) }).parse(d))
  .handler(async ({ data, context }): Promise<ActionResult> => {
    const expected = process.env["ADMIN_SETUP_CODE"];
    if (typeof expected !== "string" || expected.length < 12) {
      return { ok: false, error: "尚未設定管理員設定碼，請先依初次設定說明完成設定" };
    }
    const email = (context.claims as Record<string, unknown>)["email"];
    if (typeof email !== "string" || email.length === 0) {
      return { ok: false, error: "請使用老師的電子郵件帳號登入後再設定管理員" };
    }
    if (!safeEqual(data.code, expected)) {
      return { ok: false, error: "設定碼不正確" };
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: created, error } = await supabaseAdmin.rpc("bootstrap_first_admin", {
      p_user: context.userId,
    });
    if (error) {
      console.error("[admin-setup]", error.message);
      return { ok: false, error: "設定失敗，請稍後再試" };
    }
    if (created !== true) {
      return { ok: false, error: "系統已經有管理員，設定碼已失效" };
    }
    return { ok: true };
  });
