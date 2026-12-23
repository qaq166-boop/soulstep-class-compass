import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { normalizeTaiwanMobile } from "./format";

export const SMS_NOT_CONFIGURED = "手機驗證服務尚未設定";
export const ACTIVATION_DENIED = "無法啟用帳號，請聯絡老師確認登記資料或改用登入。";
export const parentPhone = z.string().max(30).transform((value, ctx) => {
  const phone = normalizeTaiwanMobile(value);
  if (!phone) {
    ctx.addIssue({ code: "custom", message: "請輸入正確的台灣手機號碼（09 開頭共 10 碼）" });
    return z.NEVER;
  }
  return `+${phone}`;
});
export const parentPassword = z.string().min(12, "密碼至少 12 個字元").max(72, "密碼最多 72 個字元");
export const parentSignIn = z.object({ phone: parentPhone, password: z.string().min(1, "請輸入密碼").max(72) });
export const parentSignUp = z.object({ phone: parentPhone, password: parentPassword, confirmPassword: z.string() })
  .refine((data) => data.password === data.confirmPassword, { path: ["confirmPassword"], message: "兩次輸入的密碼不一致" });

type Auth = SupabaseClient<Database>["auth"];
export function parentAuthError(error: { message: string; code?: string | undefined; status?: number | undefined }, stage: "signin" | "sms" | "verify"): string {
  const text = `${error.code ?? ""} ${error.message}`.toLowerCase();
  if (error.status === 429 || /rate_limit|too many|seconds|rate limit/.test(text)) return "操作太頻繁，請稍候再試；不要連續重送驗證碼。";
  if (/captcha/.test(text)) return "安全驗證未完成或已過期，請重新整理後再試。";
  if (stage === "verify") return "驗證碼不正確或已過期，請重新輸入或重新寄送。";
  if (stage === "sms" && /provider|sms_send|phone_provider|phone signups|unsupported|not configured|手機驗證服務/.test(text)) return `${SMS_NOT_CONFIGURED}，目前無法寄送驗證碼，請聯絡老師。`;
  if (stage === "sms") return ACTIVATION_DENIED;
  if (/phone_not_confirmed|confirm/.test(text)) return "手機尚未完成驗證，請選「首次註冊／啟用帳號」。";
  return "手機號碼或密碼不正確，或帳號尚未啟用。";
}

/** Password-only: never calls an SMS endpoint. */
export async function signInParent(auth: Auth, phone: string, password: string) {
  return auth.signInWithPassword({ phone, password });
}

/** Discard the SMS-only session before obtaining the password-authenticated session. */
export async function verifyAndSignInParent(auth: Auth, phone: string, token: string, password: string) {
  const verified = await auth.verifyOtp({ phone, token, type: "sms" });
  if (verified.error) return { stage: "verify" as const, error: verified.error };
  const signedOut = await auth.signOut({ scope: "local" });
  if (signedOut.error) return { stage: "signin" as const, error: signedOut.error };
  const signedIn = await signInParent(auth, phone, password);
  return { stage: "signin" as const, error: signedIn.error };
}
