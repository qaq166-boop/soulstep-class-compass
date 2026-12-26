import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { changeParentPassword, parentChangePassword } from "@/lib/parent-auth";

type Client = SupabaseClient<Database>;

function clientMock(overrides: { auth?: Record<string, unknown>; rpc?: unknown } = {}) {
  return {
    auth: {
      getUser: vi
        .fn()
        .mockResolvedValue({ data: { user: { phone: "+886912345678" } }, error: null }),
      signInWithPassword: vi.fn(),
      signInWithOtp: vi.fn(),
      verifyOtp: vi.fn(),
      signUp: vi.fn(),
      ...overrides.auth,
    },
    rpc: overrides.rpc ?? vi.fn().mockResolvedValue({ data: null, error: null }),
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
    const client = clientMock({
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }) },
    });
    const result = await changeParentPassword(client as unknown as Client, {
      currentPassword: "old-password-1",
      newPassword: "new-password-12",
    });
    expect(result).toEqual({ ok: false, error: "請先登入" });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("RPC 回傳目前密碼不正確時顯示該訊息", async () => {
    const client = clientMock({
      rpc: vi.fn().mockResolvedValue({ data: null, error: { message: "目前的密碼不正確" } }),
    });
    const result = await changeParentPassword(client as unknown as Client, {
      currentPassword: "wrong-password",
      newPassword: "new-password-12",
    });
    expect(result).toEqual({ ok: false, error: "目前的密碼不正確" });
    expect(client.rpc).toHaveBeenCalledWith("change_my_password", {
      old_password: "wrong-password",
      new_password: "new-password-12",
    });
  });

  it("成功時呼叫 RPC 變更密碼，且不發 SMS", async () => {
    const client = clientMock();
    const result = await changeParentPassword(client as unknown as Client, {
      currentPassword: "old-password-1",
      newPassword: "new-password-12",
    });
    expect(result).toEqual({ ok: true });
    expect(client.rpc).toHaveBeenCalledWith("change_my_password", {
      old_password: "old-password-1",
      new_password: "new-password-12",
    });
    expect(client.auth.signInWithPassword).not.toHaveBeenCalled();
    expect(client.auth.signInWithOtp).not.toHaveBeenCalled();
    expect(client.auth.verifyOtp).not.toHaveBeenCalled();
    expect(client.auth.signUp).not.toHaveBeenCalled();
  });

  it("非密碼登入時顯示 RPC 的提示訊息", async () => {
    const client = clientMock({
      rpc: vi.fn().mockResolvedValue({
        data: null,
        error: { message: "請使用手機號碼與密碼登入後再變更密碼" },
      }),
    });
    const result = await changeParentPassword(client as unknown as Client, {
      currentPassword: "old-password-1",
      newPassword: "new-password-12",
    });
    expect(result).toEqual({
      ok: false,
      error: "請使用手機號碼與密碼登入後再變更密碼",
    });
  });

  it("RPC 回傳新密碼與目前密碼相同時顯示該訊息", async () => {
    const client = clientMock({
      rpc: vi.fn().mockResolvedValue({
        data: null,
        error: { message: "新密碼不可與目前的密碼相同" },
      }),
    });
    const result = await changeParentPassword(client as unknown as Client, {
      currentPassword: "old-password-1",
      newPassword: "new-password-12",
    });
    expect(result).toEqual({ ok: false, error: "新密碼不可與目前的密碼相同" });
  });

  it("其他 RPC 失敗時回傳一般錯誤訊息", async () => {
    const client = clientMock({
      rpc: vi.fn().mockResolvedValue({ data: null, error: { message: "Database error" } }),
    });
    const result = await changeParentPassword(client as unknown as Client, {
      currentPassword: "old-password-1",
      newPassword: "new-password-12",
    });
    expect(result).toEqual({
      ok: false,
      error: "目前無法變更密碼，請稍後再試或聯絡老師。",
    });
  });
});
