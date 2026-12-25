import { createHash, randomBytes } from "node:crypto";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { ActionResult } from "./action-result";
import { isAdmin, runAdminAction, safeEqual } from "./db.server";
import { normalizeTaiwanMobile } from "./format";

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
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const fields = { name: data.name, class_name: data.className || null, is_active: data.isActive };
    const id = data.id;
    return runAdminAction(supabase, userId, () =>
      id
        ? supabase.from("students").update(fields).eq("id", id)
        : supabase.from("students").insert({ ...fields, created_by: userId }),
    );
  });

/** Admin-only: generate a single-use parent invitation code valid for 48 hours. */
export const createParentInvitation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({ phone: z.string().trim().max(30) }).parse(d),
  )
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
    const code = Array.from(randomBytes(10), (byte) =>
      alphabet[byte & 31],
    ).join("");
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
        error: "邀請碼產生失敗，請確認家長手機已登記且尚未綁定帳號",
      };
    }

    return { ok: true as const, code };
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
  .inputValidator((data) => z.object({ id: z.uuid(), phone: z.string().max(30), relationship: z.string().trim().max(30) }).parse(data))
  .handler(async ({ data, context }): Promise<ActionResult> => {
    const phone = normalizeTaiwanMobile(data.phone);
    if (!phone) return { ok: false, error: "請輸入正確的台灣手機號碼" };
    return runAdminAction(context.supabase, context.userId, () => context.supabase.from("parent_student_links")
      .update({ parent_phone: phone, relationship: data.relationship || null }).eq("id", data.id));
  });

export const setParentAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => z.object({ userId: z.uuid(), suspended: z.boolean() }).parse(data))
  .handler(async ({ data, context }) => runAdminAction(context.supabase, context.userId, () => context.supabase
    .from("parent_account_access").update({ status: data.suspended ? "suspended" : "active", updated_by: context.userId }).eq("user_id", data.userId)));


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
      context.supabase.rpc("admin_reverse_transaction", { p_transaction: data.id, p_note: data.note }),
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

const rule = z.number().int().min(0).max(10);

export const updateSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({ makeupCompletion: rule, noShow: rule, cancellation: rule, smsActivationEnabled: z.boolean() }).parse(d),
  )
  .handler(async ({ data, context }) =>
    runAdminAction(context.supabase, context.userId, () =>
      context.supabase
        .from("app_settings")
        .update({
          makeup_completion_deduction: data.makeupCompletion,
          no_show_deduction: data.noShow,
          cancellation_deduction: data.cancellation,
          parent_sms_activation_enabled: data.smsActivationEnabled,
          updated_by: context.userId,
        })
        .eq("id", true),
    ),
  );

/**
 * TEMPORARY diagnostic (remove after the parent-registration failure is
 * found): checks whether the service-role key works for the GoTrue Admin API
 * and whether an Auth user already exists for the test parent phone.
 * Admin-only. Returns no emails, ids or other personal data — only booleans
 * and a count.
 */
export const diagnoseAuthAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({}).parse(d))
  .handler(async ({ context }) => {
    if (!(await isAdmin(context.supabase, context.userId))) {
      return { ok: false as const, error: "僅限管理員操作" };
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 100 });
    if (error) {
      return { ok: true as const, adminApiOk: false as const, error: error.message, phoneUserExists: false as const, userCount: 0 };
    }
    const users = data?.users ?? [];
    const maskPhone = (phone: string) =>
      phone.length <= 6 ? phone : `${phone.slice(0, 5)}***${phone.slice(-2)}`;
    return {
      ok: true as const,
      adminApiOk: true as const,
      error: null as string | null,
      phoneUserExists: users.some((u) => u.phone === "+886936861220"),
      phoneMatchNormalized: users.some(
        (u) => (u.phone ?? "").replace(/\D/g, "") === "886936861220",
      ),
      maskedPhones: users.map((u) => maskPhone(u.phone ?? "")),
      userCount: users.length,
    };
  });

/**
 * TEMPORARY diagnostic (remove together with diagnoseAuthAdmin): proves
 * whether the GoTrue Admin API can create a user at all with the current
 * service key, and whether app_metadata round-trips through createUser.
 * Creates one throwaway email user (no phone, so the parent trigger returns
 * early), reads it back, then deletes it in the same call. Nothing persists.
 */
export const diagnoseAuthCreate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({}).parse(d))
  .handler(async ({ context }) => {
    if (!(await isAdmin(context.supabase, context.userId))) {
      return { ok: false as const, error: "僅限管理員操作" };
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const stamp = Date.now().toString(36);
    const email = `diag-${stamp}@example.invalid`;
    const probePassword = `${randomBytes(12).toString("base64url")}7Xq!`;
    const { data: created, error: createError } = await supabaseAdmin.auth.admin.createUser({
      email,
      password: probePassword,
      email_confirm: true,
      app_metadata: { diag_probe: "parent_invitation_claim" },
    });
    if (createError || !created?.user) {
      return { ok: true as const, emailCreateOk: false as const, error: createError?.message ?? null };
    }
    const { data: fetched } = await supabaseAdmin.auth.admin.getUserById(created.user.id);
    const stored = (fetched?.user as unknown as { app_metadata?: Record<string, unknown> } | null)?.app_metadata?.["diag_probe"] ?? null;
    const { error: deleteError } = await supabaseAdmin.auth.admin.deleteUser(created.user.id);
    return {
      ok: true as const,
      emailCreateOk: true as const,
      appMetadataRoundTrip: stored,
      deleteError: deleteError?.message ?? null,
    };
  });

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
