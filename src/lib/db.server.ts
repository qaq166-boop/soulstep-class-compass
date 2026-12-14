import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { ActionResult } from "./action-result";

type Db = SupabaseClient<Database>;
type DbError = { code?: string; message: string } | null;
type DbCall = () => PromiseLike<{ error: DbError }>;

const GENERIC = "操作失敗，請稍後再試";

function toMessage(error: NonNullable<DbError>): string {
  // P0001 = an explicit rule raised by our own database functions; the text is written for users.
  if (error.code === "P0001") return error.message;
  if (error.code === "23505") return "資料重複：相同的資料已經存在";
  if (error.code === "23514") return "資料格式不正確，請檢查輸入內容";
  if (error.code === "23503") return "此資料仍被其他紀錄使用，無法變更";
  if (error.code === "42501") return "沒有權限執行這個操作";
  console.error("[db]", error.code, error.message);
  return GENERIC;
}

export async function runAction(call: DbCall): Promise<ActionResult> {
  const { error } = await call();
  if (error) return { ok: false, error: toMessage(error) };
  return { ok: true };
}

export async function isAdmin(supabase: Db, userId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc("has_role", { _user_id: userId, _role: "admin" });
  if (error) {
    console.error("[db] has_role", error.message);
    return false;
  }
  return data === true;
}

/** Every admin write goes through here: the role is checked on the server before the write runs. */
export async function runAdminAction(supabase: Db, userId: string, call: DbCall): Promise<ActionResult> {
  if (!(await isAdmin(supabase, userId))) return { ok: false, error: "僅限管理員操作" };
  return runAction(call);
}

export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
