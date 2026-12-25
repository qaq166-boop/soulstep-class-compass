import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { changeParentPassword, parentChangePassword } from "@/lib/parent-auth";

type Auth = SupabaseClient<Database>["auth"];

function authMock(overrides: Record<string, unknown> = {}) {
  return {
    getUser: vi.fn().mockResolvedValue({ data: { user: { phone: "+886912345678" } }, error: null }),
    signInWithPassword: vi.fn().mockResolvedValue({ error: null }),
    updateUser: vi.fn().mockResolvedValue({ error: null }),
    signInWithOtp: vi.fn(),
    verifyOtp: vi.fn(),
    signUp: vi.fn(),
    ...overrides,
  };
}

describe("變更密碼的輸入驗證", () => {
  it("新密碼至少 12 個字元", () => {
    expect(
      parentChangePassword.safeParse({
        currentPassword: "old-password-1",
        newPassword: "short",
        confirmPassword: "short",
      }).success,
    ).toBe(false);
  });

  it("新密碼最多 72 個字元", () => {
    const long = "a".repeat(73);
    expect(
      parentChangePassword.safeParse({
        currentPassword: "old-password-1",
        newPassword: long,
        confirmPassword: long,
      }).success,
    ).toBe(false);
  });

  it("兩次輸入的新密碼必須一致", () => {
    const result = parentChangePassword.safeParse({
      currentPassword: "old-password-1",
      newPassword: "new-password-12",
      confirmPassword: "different-password",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toBe("兩次輸入的密碼不一致");
    }
  });

  it("新密碼不能與目前密碼相同", () => {
    const result = parentChangePassword.safeParse({
      currentPassword: "same-password-1",
      newPassword: "same-password-1",
      confirmPassword: "same-password-1",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toBe("新密碼不能與目前密碼相同");
    }
  });

  it("符合規則時通過", () => {
    expect(
      parentChangePassword.safeParse({
        currentPassword: "old-password-1",
        newPassword: "new-password-12",
        confirmPassword: "new-password-12",
      }).success,
    ).toBe(true);
  });
});

describe("changeParentPassword", () => {
  it("未登入時要求先登入", async () => {
    const auth = authMock({
      getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }),
    });
    const result = await changeParentPassword(auth as unknown as Auth, {
      currentPassword: "old-password-1",
      newPassword: "new-password-12",
    });
    expect(result).toEqual({ ok: false, error: "請先登入" });
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it("目前密碼不正確時不呼叫更新", async () => {
    const auth = authMock({
      signInWithPassword: vi
        .fn()
        .mockResolvedValue({ error: { message: "Invalid login credentials" } }),
    });
    const result = await changeParentPassword(auth as unknown as Auth, {
      currentPassword: "wrong-password",
      newPassword: "new-password-12",
    });
    expect(result).toEqual({ ok: false, error: "目前密碼不正確，請確認後再試。" });
    expect(auth.signInWithPassword).toHaveBeenCalledWith({
      phone: "+886912345678",
      password: "wrong-password",
    });
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it("成功時先驗證目前密碼再更新為新密碼，且不發 SMS", async () => {
    const auth = authMock();
    const result = await changeParentPassword(auth as unknown as Auth, {
      currentPassword: "old-password-1",
      newPassword: "new-password-12",
    });
    expect(result).toEqual({ ok: true });
    expect(auth.signInWithPassword).toHaveBeenCalledWith({
      phone: "+886912345678",
      password: "old-password-1",
    });
    expect(auth.updateUser).toHaveBeenCalledWith({ password: "new-password-12" });
    expect(auth.signInWithOtp).not.toHaveBeenCalled();
    expect(auth.verifyOtp).not.toHaveBeenCalled();
    expect(auth.signUp).not.toHaveBeenCalled();
  });

  it("資料庫防護擋下更新時回傳 blocked，請家長聯絡老師", async () => {
    const auth = authMock({
      updateUser: vi.fn().mockResolvedValue({
        error: { message: "密碼復原須由管理員人工核對身分，請聯絡老師" },
      }),
    });
    const result = await changeParentPassword(auth as unknown as Auth, {
      currentPassword: "old-password-1",
      newPassword: "new-password-12",
    });
    expect(result).toEqual({
      ok: false,
      blocked: true,
      error: "目前無法自行變更密碼：帳號受老師人工核對保護，請聯絡老師協助更換密碼。",
    });
  });

  it("其他更新失敗時回傳一般錯誤訊息", async () => {
    const auth = authMock({
      updateUser: vi.fn().mockResolvedValue({ error: { message: "Database error" } }),
    });
    const result = await changeParentPassword(auth as unknown as Auth, {
      currentPassword: "old-password-1",
      newPassword: "new-password-12",
    });
    expect(result).toEqual({
      ok: false,
      error: "目前無法變更密碼，請稍後再試或聯絡老師。",
    });
  });
});
