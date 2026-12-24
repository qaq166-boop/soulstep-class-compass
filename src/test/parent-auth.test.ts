import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { parentSignIn, parentSignUp, signInParent } from "@/lib/parent-auth";

type Auth = SupabaseClient<Database>["auth"];
function authMock() {
  return {
    signInWithPassword: vi.fn().mockResolvedValue({ error: null }),
    verifyOtp: vi.fn().mockResolvedValue({ error: null }),
    signOut: vi.fn().mockResolvedValue({ error: null }),
    signInWithOtp: vi.fn(),
    signUp: vi.fn(),
  };
}
describe("家長手機密碼登入", () => {
  it("統一台灣本地與國際手機格式為 E.164", () => {
    for (const phone of ["0912345678", "+886 912 345 678", "886912345678"]) {
      expect(parentSignIn.parse({ phone, password: "test-password" }).phone).toBe("+886912345678");
    }
    expect(
      parentSignIn.safeParse({ phone: "+14155552671", password: "test-password" }).success,
    ).toBe(false);
  });
  it("首次密碼至少 12 字元且須一致", () => {
    expect(
      parentSignUp.safeParse({ phone: "0912345678", password: "short", confirmPassword: "short" })
        .success,
    ).toBe(false);
    expect(
      parentSignUp.safeParse({
        phone: "0912345678",
        password: "long-password",
        confirmPassword: "different-password",
      }).success,
    ).toBe(false);
    expect(
      parentSignUp.safeParse({
        phone: "0912345678",
        password: "long-password",
        confirmPassword: "long-password",
      }).success,
    ).toBe(true);
  });
  it("日常登入只呼叫手機密碼 API，不發 SMS", async () => {
    const auth = authMock();
    await signInParent(auth as unknown as Auth, "+886912345678", "test-password");
    expect(auth.signInWithPassword).toHaveBeenCalledWith({
      phone: "+886912345678",
      password: "test-password",
    });
    expect(auth.signInWithOtp).not.toHaveBeenCalled();
    expect(auth.verifyOtp).not.toHaveBeenCalled();
    expect(auth.signUp).not.toHaveBeenCalled();
  });
});
