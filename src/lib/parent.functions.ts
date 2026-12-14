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
      })
      .parse(d),
  )
  .handler(async ({ data, context }) =>
    runAction(() =>
      context.supabase.rpc("request_makeup_booking", {
        p_slot: data.slotId,
        p_student: data.studentId,
        p_note: data.note,
      }),
    ),
  );

export const cancelBooking = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ bookingId: z.uuid() }).parse(d))
  .handler(async ({ data, context }) =>
    runAction(() => context.supabase.rpc("cancel_my_booking", { p_booking: data.bookingId })),
  );
