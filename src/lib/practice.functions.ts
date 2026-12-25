import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { ActionResult } from "./action-result";
import { runAction, runAdminAction } from "./db.server";
import {
  notifyLine,
  practiceBookedMessage,
  practiceCancelledMessage,
  practiceRecurringBookedMessage,
} from "./line-notify.server";
import {
  getPracticeCancelTarget,
  getPracticeSlotTarget,
  getPracticeTemplateTarget,
} from "./line-notify-targets.server";
import { findDuplicateSlotTemplate } from "./makeup-slots";

const note = z.string().trim().max(300);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
/** A practice template or slot may leave the class empty: open to every class. */
const className = z.enum(["入門班", "初階班", "進階班"]).nullable();

/**
 * Creates or edits a weekly recurring practice slot template. Templates are never
 * deleted, only deactivated; editing one only affects slots generated afterwards.
 */
export const savePracticeSlotTemplate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        id: z.uuid().optional(),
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
    const fields = {
      weekday: data.weekday,
      start_time: data.startTime,
      end_time: data.endTime,
      capacity: data.capacity,
      class_name: data.className,
      location: data.location || null,
    };
    return runAdminAction(supabase, userId, async () => {
      // Two identical templates would generate two slots at the same time every week.
      // Editing a template must not trip over its own row, so it is left out of the check.
      const existing = await supabase
        .from("practice_slot_templates")
        .select("id, weekday, start_time, end_time, class_name, location");
      if (existing.error) return { error: existing.error };
      const others = data.id ? existing.data.filter((t) => t.id !== data.id) : existing.data;
      if (findDuplicateSlotTemplate(others, fields)) {
        return {
          error: {
            code: "P0001",
            message: "已經有相同的每週重複範本了，請直接編輯或重新啟用舊範本",
          },
        };
      }
      return data.id
        ? supabase.from("practice_slot_templates").update(fields).eq("id", data.id)
        : supabase.from("practice_slot_templates").insert({ ...fields, created_by: userId });
    });
  });

/** Switches a practice slot template on or off. A deactivated template generates no new slots. */
export const setPracticeSlotTemplateActive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.uuid(), isActive: z.boolean() }).parse(d))
  .handler(async ({ data, context }) =>
    runAdminAction(context.supabase, context.userId, () =>
      context.supabase
        .from("practice_slot_templates")
        .update({ is_active: data.isActive })
        .eq("id", data.id),
    ),
  );

/**
 * Creates or edits a one-off practice slot by hand. Generated slots keep their
 * template link and are edited the same way; the template itself is untouched.
 * Practice slots have no note field and no "closed" state: open, full (system) or cancelled.
 */
export const savePracticeSlot = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        id: z.uuid().optional(),
        slotDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        startTime: time,
        endTime: time,
        capacity: z.number().int().min(1).max(200),
        className,
        location: z.string().trim().max(100),
        status: z.enum(["open", "cancelled"]),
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
      class_name: data.className,
      location: data.location || null,
      status: data.status,
    };
    return runAdminAction(supabase, userId, () =>
      data.id
        ? supabase.from("practice_slots").update(fields).eq("id", data.id)
        : supabase.from("practice_slots").insert({ ...fields, created_by: userId }),
    );
  });

/**
 * Admin-only: soft-deletes one practice slot (see migration 0023). The row stays so
 * the weekly generator does not recreate that day. Confirmed one-off bookings on the
 * slot are cancelled together with the given reason; recurring bookings are untouched
 * (they point at the template, and that day simply stops listing the student).
 * Returns how many bookings were cancelled.
 */
export const deletePracticeSlot = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.uuid(), note }).parse(d))
  .handler(
    async ({
      data,
      context,
    }): Promise<{ ok: true; cancelled: number } | { ok: false; error: string }> => {
      let cancelled = 0;
      const result = await runAdminAction(context.supabase, context.userId, async () => {
        // Practice bookings are read-only for app roles, so each cancellation goes
        // through the RPC, which lets an admin cancel any booking.
        const listed = await context.supabase
          .from("practice_bookings")
          .select("id")
          .eq("slot_id", data.id)
          .eq("status", "confirmed");
        if (listed.error) return { error: listed.error };
        for (const row of listed.data ?? []) {
          const gone = await context.supabase.rpc("cancel_practice_booking", {
            p_booking_id: row.id,
            p_note: data.note,
          });
          if (gone.error) return { error: gone.error };
          cancelled += 1;
        }
        return context.supabase
          .from("practice_slots")
          .update({ status: "cancelled", deleted_at: new Date().toISOString() })
          .eq("id", data.id);
      });
      return result.ok ? { ok: true, cancelled } : result;
    },
  );

/** Generates bookable practice slots from the active templates for a date range. Idempotent: pressing twice creates nothing new. */
export const generatePracticeSlots = createServerFn({ method: "POST" })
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
      if (days > 366) return { ok: false, error: "一次最多只能產生一年內的練習時段" };
      let generated = 0;
      const result = await runAdminAction(context.supabase, context.userId, async () => {
        const response = await context.supabase.rpc("generate_practice_slots_from_templates", {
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

/**
 * Books one practice slot for a child. The booking is confirmed at once: practice
 * needs no teacher approval and never deducts classes. The database enforces
 * ownership, class, capacity and that the slot is still in the future.
 */
export const bookPracticeSlot = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ slotId: z.uuid(), studentId: z.uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const target = await getPracticeSlotTarget(context.supabase, data.slotId, data.studentId);
    const result = await runAction(() =>
      context.supabase.rpc("book_practice_slot", {
        p_slot_id: data.slotId,
        p_student_id: data.studentId,
      }),
    );
    if (result.ok && target) {
      await notifyLine(target.lineUserId, practiceBookedMessage(target));
    }
    return result;
  });

/**
 * Books a fixed weekly practice slot for a child: every week until cancelled, with no
 * end date. Existing one-off bookings on this template's coming dates fold into it.
 */
export const bookPracticeRecurring = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ templateId: z.uuid(), studentId: z.uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const target = await getPracticeTemplateTarget(
      context.supabase,
      data.templateId,
      data.studentId,
    );
    const result = await runAction(() =>
      context.supabase.rpc("book_practice_recurring", {
        p_template_id: data.templateId,
        p_student_id: data.studentId,
      }),
    );
    if (result.ok && target) {
      await notifyLine(target.lineUserId, practiceRecurringBookedMessage(target));
    }
    return result;
  });

/**
 * Cancels one practice booking. A parent can only cancel their own child's; a
 * recurring booking stops from that week on. Never touches balances or the ledger.
 */
export const cancelPracticeBooking = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ bookingId: z.uuid(), note }).parse(d))
  .handler(async ({ data, context }) => {
    // Read the booking (one-off slot or weekly template) before cancelling it.
    const target = await getPracticeCancelTarget(context.supabase, data.bookingId);
    const result = await runAction(() =>
      context.supabase.rpc("cancel_practice_booking", {
        p_booking_id: data.bookingId,
        p_note: data.note,
      }),
    );
    if (result.ok && target) {
      await notifyLine(target.lineUserId, practiceCancelledMessage(target));
    }
    return result;
  });
