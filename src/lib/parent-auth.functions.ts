import { createHash, randomBytes } from "node:crypto";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { parentPhone } from "./parent-auth";

type SupabaseAdminClient = SupabaseClient<Database>;

/**
 * claim 失敗後，用邀請碼雜湊直接查表，區分失敗原因。
 * 只回傳原因文字，不把雜湊或其他欄位帶回前端。
 */
async function diagnoseInvitationClaimFailure(
  supabaseAdmin: SupabaseAdminClient,
  phone: string,
  codeHash: string,
): Promise<string> {
  const { data: row, error } = await supabaseAdmin
    .from("parent_invitation_codes")
    .select("parent_phone, expires_at, claimed_at, used_at, revoked_at")
    .eq("code_hash", codeHash)
    .maybeSingle();

  if (error) {
    console.error("[parent-registration] Invitation lookup failed:", error.message);
    return "邀請碼驗證失敗，請稍後再試或聯絡老師。";
  }
  if (!row) return "邀請碼不正確，請確認後再試。";
  if (row.parent_phone !== phone) return "手機號碼與邀請碼不符，請確認後再試。";
  if (row.revoked_at) return "邀請碼已失效，請聯絡老師重新產生一組。";
  if (row.used_at ?? row.claimed_at) return "邀請碼已被使用，請聯絡老師重新產生一組。";
  if (new Date(row.expires_at).getTime() <= Date.now())
    return "邀請碼已過期，請聯絡老師重新產生一組。";
  return "邀請碼驗證失敗，請聯絡老師。";
}

/**
 * Parent first-time registration using a single-use teacher invitation code.
 *
 * No SMS is involved: the teacher generates the code in the admin panel and
 * forwards it to the parent over LINE. Account creation is done in two steps
 * so the Auth lifecycle trigger sees a NULL phone_confirmed_at on INSERT:
 * first create the account unconfirmed, then mark the phone verified. The
 * second step fires the sync trigger that binds the parent to their children.
 */
export const registerParent = createServerFn({ method: "POST" })
  .inputValidator((data) =>
    z
      .object({
        phone: parentPhone,
        invitationCode: z.string().trim().min(1).max(30),
        password: z.string().min(12).max(72),
      })
      .parse(data),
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
      if (claimError) console.error("[parent-registration] Claim failed:", claimError.message);
      return {
        ok: false as const,
        error: await diagnoseInvitationClaimFailure(supabaseAdmin, phone, codeHash),
      };
    }

    // Step 1: create the account WITHOUT phone_confirm, so phone_confirmed_at
    // stays NULL on INSERT (the Auth lifecycle trigger requires that).
    // The admin create call sends no SMS.
    const { data: created, error: createError } = await supabaseAdmin.auth.admin.createUser({
      phone: data.phone,
      password: data.password,
      app_metadata: {
        parent_invitation_claim: claimTokenHash,
      },
    });

    if (createError || !created?.user) {
      console.error("[parent-registration] Account creation failed:", createError?.message);
      // TEMPORARY diagnostic (revert after diagnosis): surface the real
      // GoTrue error so the exact failure reason is visible on screen.
      return {
        ok: false as const,
        error: `帳號建立失敗（診斷）：${createError?.message ?? "未知錯誤"}`,
      };
    }

    // Step 2: mark the phone verified now that the invitation has proven the
    // teacher registered this number. Do NOT report success if this fails:
    // the account would exist but unconfirmed, and the invitation code is
    // already spent, so the parent must ask the teacher for a new code.
    const { error: confirmError } = await supabaseAdmin.auth.admin.updateUserById(created.user.id, {
      phone_confirm: true,
    });

    if (confirmError) {
      console.error("[parent-registration] Phone confirmation failed:", confirmError.message);
      return {
        ok: false as const,
        error: "帳號已建立但驗證未完成，邀請碼已失效，請聯絡老師重新產生邀請碼。",
      };
    }

    return { ok: true as const };
  });
