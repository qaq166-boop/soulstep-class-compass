import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { runAction } from "./db.server";

export const requestBooking = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        slotId: z.uuid(),
        studentId: z.uuid(),
        note: z.string().trim().max(300),
        sessionId: z.uuid().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const sessionId = data.sessionId;
    return runAction(() =>
      sessionId
        ? context.supabase.rpc("request_makeup_booking_for_session", {
            p_slot: data.slotId,
            p_student: data.studentId,
            p_note: data.note,
            p_session: sessionId,
          })
        : context.supabase.rpc("request_makeup_booking", {
            p_slot: data.slotId,
            p_student: data.studentId,
            p_note: data.note,
          }),
    );
  });

export const cancelBooking = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ bookingId: z.uuid() }).parse(d))
  .handler(async ({ data, context }) =>
    runAction(() => context.supabase.rpc("cancel_my_booking", { p_booking: data.bookingId })),
  );

/** Leave takes effect at once; the database enforces ownership and the two-hour cutoff. */
export const requestLeave = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ sessionId: z.uuid(), reason: z.string().trim().max(300) }).parse(d))
  .handler(async ({ data, context }) =>
    runAction(() => context.supabase.rpc("request_class_leave", { p_session: data.sessionId, p_reason: data.reason })),
  );

export const cancelLeave = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ sessionId: z.uuid() }).parse(d))
  .handler(async ({ data, context }) =>
    runAction(() => context.supabase.rpc("cancel_class_leave", { p_session: data.sessionId })),
  );
