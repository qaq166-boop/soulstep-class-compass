import { createHash, randomBytes } from "node:crypto";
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
/** Parent first-time registration using a single-use teacher invitation code. */
export const registerParent = createServerFn({ method: "POST" })
  .inputValidator((data) =>
    z.object({
      phone: parentPhone,
      invitationCode: z.string().trim().min(1).max(30),
      password: z.string().min(12).max(72),
    }).parse(data),
  )
  .handler(async ({ data }) => {
    const phone = data.phone.replace(/^\+/, "");
    const code = data.invitationCode.replace(/[\s-]/g, "").toUpperCase();

    if (!/^8869[0-9]{8}$/.test(phone) || !/^[A-HJ-NP-Z2-9]{10}$/.test(code)) {
      return { ok: false as const, error: "手機號碼或邀請碼不正確，請確認後再試。" };
    }

    const codeHash = createHash("sha256").update(code).digest("hex");
    const claimToken = randomBytes(32).toString("hex");
    const claimTokenHash = createHash("sha256").update(claimToken).digest("hex");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: claimed, error: claimError } = await supabaseAdmin.rpc(
      "claim_parent_invitation",
      {
        p_phone: phone,
        p_code_hash: codeHash,
        p_claim_token_hash: claimTokenHash,
      },
    );

    if (claimError || claimed !== true) {
      return { ok: false as const, error: "手機號碼或邀請碼不正確、已使用或已過期，請聯絡老師。" };
    }

    const { error: createError } = await supabaseAdmin.auth.admin.createUser({
      phone: data.phone,
      password: data.password,
      phone_confirm: true,
      app_metadata: {
        parent_invitation_claim: claimToken,
      },
    });

    if (createError) {
      console.error("[parent-registration] Account creation failed:", createError.message);
      return { ok: false as const, error: "帳號建立失敗，請稍後再試或聯絡老師。" };
    }

    return { ok: true as const };
  });
