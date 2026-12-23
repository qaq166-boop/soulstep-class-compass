import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { parentSignIn, parentSignUp, parentAuthError, signInParent, verifyAndSignInParent } from "@/lib/parent-auth";

type Auth = SupabaseClient<Database>["auth"];
function authMock() {
  return { signInWithPassword: vi.fn().mockResolvedValue({ error: null }), verifyOtp: vi.fn().mockResolvedValue({ error: null }), signOut: vi.fn().mockResolvedValue({ error: null }), signInWithOtp: vi.fn(), signUp: vi.fn() };
}
describe("家長手機密碼登入", () => {
  it("統一台灣本地與國際手機格式為 E.164", () => {
    for (const phone of ["0912345678", "+886 912 345 678", "886912345678"]) {
      expect(parentSignIn.parse({ phone, password: "test-password" }).phone).toBe("+886912345678");
    }
    expect(parentSignIn.safeParse({ phone: "+14155552671", password: "test-password" }).success).toBe(false);
  });
  it("首次密碼至少 12 字元且須一致", () => {
    expect(parentSignUp.safeParse({ phone: "0912345678", password: "short", confirmPassword: "short" }).success).toBe(false);
    expect(parentSignUp.safeParse({ phone: "0912345678", password: "long-password", confirmPassword: "different-password" }).success).toBe(false);
    expect(parentSignUp.safeParse({ phone: "0912345678", password: "long-password", confirmPassword: "long-password" }).success).toBe(true);
  });
  it("日常登入只呼叫手機密碼 API，不發 SMS", async () => {
    const auth = authMock();
    await signInParent(auth as unknown as Auth, "+886912345678", "test-password");
    expect(auth.signInWithPassword).toHaveBeenCalledWith({ phone: "+886912345678", password: "test-password" });
    expect(auth.signInWithOtp).not.toHaveBeenCalled();
    expect(auth.verifyOtp).not.toHaveBeenCalled();
    expect(auth.signUp).not.toHaveBeenCalled();
  });
  it("首次驗證成功後捨棄 SMS session 並以密碼登入", async () => {
    const auth = authMock();
    const result = await verifyAndSignInParent(auth as unknown as Auth, "+886912345678", "123456", "test-password");
    expect(result.error).toBeNull();
    expect(auth.verifyOtp).toHaveBeenCalledWith({ phone: "+886912345678", token: "123456", type: "sms" });
    expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(auth.signOut.mock.invocationCallOrder[0]).toBeLessThan(auth.signInWithPassword.mock.invocationCallOrder[0]!);
  });
  it("錯誤 OTP 不會登入也不會假成功", async () => {
    const auth = authMock();
    auth.verifyOtp.mockResolvedValue({ error: { message: "expired" } });
    const result = await verifyAndSignInParent(auth as unknown as Auth, "+886912345678", "000000", "test-password");
    expect(result.stage).toBe("verify");
    expect(result.error).toEqual({ message: "expired" });
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });
  it("簡訊未設定、限額與過期提示互不混淆", () => {
    expect(parentAuthError({ code: "sms_send_failed", message: "provider not configured" }, "sms")).toContain("手機驗證服務尚未設定");
    expect(parentAuthError({ status: 429, message: "rate limit" }, "sms")).toContain("操作太頻繁");
    expect(parentAuthError({ message: "Token has expired" }, "verify")).toContain("已過期");
  });
});
