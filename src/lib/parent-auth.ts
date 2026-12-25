import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { normalizeTaiwanMobile } from "./format";

export const parentPhone = z
  .string()
  .max(30)
  .transform((value, ctx) => {
    const phone = normalizeTaiwanMobile(value);
    if (!phone) {
      ctx.addIssue({ code: "custom", message: "請輸入正確的台灣手機號碼（09 開頭共 10 碼）" });
      return z.NEVER;
    }
    return `+${phone}`;
  });
export const parentPassword = z
  .string()
  .min(12, "密碼至少 12 個字元")
  .max(72, "密碼最多 72 個字元");
export const parentSignIn = z.object({
  phone: parentPhone,
  password: z.string().min(1, "請輸入密碼").max(72),
});
export const parentSignUp = z
  .object({ phone: parentPhone, password: parentPassword, confirmPassword: z.string() })
  .refine((data) => data.password === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "兩次輸入的密碼不一致",
  });

export const parentChangePassword = z
  .object({
    currentPassword: z.string().min(1, "請輸入目前密碼").max(72),
    newPassword: parentPassword,
    confirmPassword: z.string(),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "兩次輸入的密碼不一致",
  })
  .refine((data) => data.newPassword !== data.currentPassword, {
    path: ["newPassword"],
    message: "新密碼不能與目前密碼相同",
  });

type Auth = SupabaseClient<Database>["auth"];

/** Password-only: never calls an SMS endpoint. */
export async function signInParent(auth: Auth, phone: string, password: string) {
  return auth.signInWithPassword({ phone, password });
}

export type ChangePasswordResult = { ok: true } | { ok: false; error: string; blocked?: boolean };

const PASSWORD_GUARD_MESSAGE = "密碼復原須由管理員人工核對身分";

/**
 * Parent self-service password change, using the signed-in session only.
 * The current password is verified by signing in again; no SMS is involved.
 *
 * NOTE: the database guard `guard_parent_auth_identity` (migration 0015) blocks
 * password changes for confirmed phone accounts unless the teacher's
 * `admin_reset_parent_password` wrote a reset row in the same transaction, so
 * `updateUser` currently fails for every real parent with the guard message.
 * This function surfaces that case as `blocked: true` instead of a generic
 * error, so the UI can tell the parent to ask the teacher. The guard itself
 * can only be relaxed by a database migration (Lovable); until then this
 * feature is wired up but cannot complete a change.
 */
export async function changeParentPassword(
  auth: Auth,
  input: { currentPassword: string; newPassword: string },
): Promise<ChangePasswordResult> {
  const { data: userData, error: userError } = await auth.getUser();
  const phone = userData?.user?.phone;
  if (userError || !phone) {
    return { ok: false, error: "請先登入" };
  }

  const { error: signInError } = await auth.signInWithPassword({
    phone,
    password: input.currentPassword,
  });
  if (signInError) {
    return { ok: false, error: "目前密碼不正確，請確認後再試。" };
  }

  const { error: updateError } = await auth.updateUser({ password: input.newPassword });
  if (updateError) {
    if (updateError.message.includes(PASSWORD_GUARD_MESSAGE)) {
      return {
        ok: false,
        blocked: true,
        error: "目前無法自行變更密碼：帳號受老師人工核對保護，請聯絡老師協助更換密碼。",
      };
    }
    console.error("[change-password] update failed:", updateError.message);
    return { ok: false, error: "目前無法變更密碼，請稍後再試或聯絡老師。" };
  }

  return { ok: true };
}
