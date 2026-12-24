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

type Auth = SupabaseClient<Database>["auth"];

/** Password-only: never calls an SMS endpoint. */
export async function signInParent(auth: Auth, phone: string, password: string) {
  return auth.signInWithPassword({ phone, password });
}
