import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { LineLinkCodeState } from "./line-link.server";

/**
 * The parent's LINE linking code for their home page. Creates a code when
 * the parent has no usable one; regenerate revokes the old code and makes a
 * new one (for example when the parent wants to bind a different LINE
 * account). The codes table is service-role-only, so this goes through the
 * service client, not the parent's own client.
 */
export const getLineLinkCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ regenerate: z.boolean().optional() }).parse(d))
  .handler(async ({ data, context }): Promise<LineLinkCodeState> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { getOrCreateLineLinkCode } = await import("./line-link.server");
    return getOrCreateLineLinkCode(supabaseAdmin, context.userId, {
      regenerate: data.regenerate ?? false,
    });
  });
