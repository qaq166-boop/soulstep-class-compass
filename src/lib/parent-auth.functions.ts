import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { parentPhone, ACTIVATION_DENIED, SMS_NOT_CONFIGURED } from "./parent-auth";
import type { ActionResult } from "./action-result";

/** Public projection of a readiness flag, never the allowlist or provider credentials. */
export const parentActivationStatus = createServerFn({ method: "GET" }).handler(async () => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin.from("app_settings").select("parent_sms_activation_enabled").eq("id", true).single();
  return { enabled: !error && data?.parent_sms_activation_enabled === true };
});

/** Not an auth substitute: the Auth lifecycle trigger independently enforces the same allowlist. */
export const checkParentActivation = createServerFn({ method: "POST" })
  .inputValidator((data) => z.object({ phone: parentPhone }).parse(data))
  .handler(async ({ data }): Promise<ActionResult> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const settings = await supabaseAdmin.from("app_settings").select("parent_sms_activation_enabled").eq("id", true).single();
    if (settings.error || !settings.data.parent_sms_activation_enabled) return { ok: false, error: SMS_NOT_CONFIGURED };
    const { data: eligible, error } = await supabaseAdmin.rpc("check_parent_registration", { p_phone: data.phone });
    if (error || eligible !== true) return { ok: false, error: ACTIVATION_DENIED };
    return { ok: true };
  });
