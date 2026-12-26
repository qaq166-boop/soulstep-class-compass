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

export type ChangePasswordResult = { ok: true } | { ok: false; error: string };

/** Error messages raised by the `change_my_password` RPC (migration 0026). */
const RPC_ERROR_MESSAGES = [
  "請先登入",
  "請使用手機號碼與密碼登入後再變更密碼",
  "請輸入目前的密碼",
  "新密碼必須為 12 到 72 個字元",
  "找不到帳號",
  "目前的密碼不正確",
  "新密碼不可與目前的密碼相同",
] as const;

/**
 * Parent self-service password change, using the signed-in session only.
 * The current password is verified server-side by the `change_my_password`
 * RPC (migration 0026, SECURITY DEFINER); no SMS is involved. The RPC only
 * ever updates the caller's own account (auth.uid()) and requires a
 * password-authenticated session, so an SMS-only login cannot change the
 * password through it. Other sessions are not signed out by the change.
 */
export async function changeParentPassword(
  client: SupabaseClient<Database>,
  input: { currentPassword: string; newPassword: string },
): Promise<ChangePasswordResult> {
  const { data: userData, error: userError } = await client.auth.getUser();
  if (userError || !userData?.user) {
    return { ok: false, error: "請先登入" };
  }

  const { error: rpcError } = await client.rpc("change_my_password", {
    old_password: input.currentPassword,
    new_password: input.newPassword,
  });
  if (rpcError) {
    const message = rpcError.message ?? "";
    const known = RPC_ERROR_MESSAGES.find((text) => message.includes(text));
    if (known) {
      return { ok: false, error: known };
    }
    console.error("[change-password] rpc failed:", message);
    return { ok: false, error: "目前無法變更密碼，請稍後再試或聯絡老師。" };
  }

  return { ok: true };
}
