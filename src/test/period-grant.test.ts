// @vitest-environment node
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import type { Database } from "@/integrations/supabase/types";
import { grantInitialPeriodClasses, initialPeriodGrantNote } from "@/lib/period-grant";

/** A minimal stand-in for the Supabase client: only the rpc call the grant uses. */
function stubClient(impl: () => Promise<{ error: { code?: string; message: string } | null }>) {
  const rpc = vi.fn(impl);
  return { client: { rpc } as unknown as SupabaseClient<Database>, rpc };
}

describe("grantInitialPeriodClasses", () => {
  it("月費新生發放 4 堂，透過 add 異動記入帳本", async () => {
    const { client, rpc } = stubClient(async () => ({ error: null }));
    const result = await grantInitialPeriodClasses(client, "student-1", "monthly");
    expect(result).toEqual({ error: null });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("admin_post_transaction", {
      p_student: "student-1",
      p_type: "add",
      p_amount: 4,
      p_note: "新學生加入：本期月費堂數 4 堂",
    });
  });

  it("季費新生發放 12 堂", async () => {
    const { client, rpc } = stubClient(async () => ({ error: null }));
    await grantInitialPeriodClasses(client, "student-2", "quarterly");
    expect(rpc).toHaveBeenCalledWith("admin_post_transaction", {
      p_student: "student-2",
      p_type: "add",
      p_amount: 12,
      p_note: "新學生加入：本期季費堂數 12 堂",
    });
  });

  it("發放失敗時把資料庫的錯誤原樣帶回，讓新增學生流程回報", async () => {
    const failure = { code: "P0001", message: "僅限管理員操作" };
    const { client } = stubClient(async () => ({ error: failure }));
    const result = await grantInitialPeriodClasses(client, "student-3", "monthly");
    expect(result).toEqual({ error: failure });
  });
});

describe("initialPeriodGrantNote", () => {
  it("月費與季費的備註寫明方案與堂數", () => {
    expect(initialPeriodGrantNote("monthly")).toBe("新學生加入：本期月費堂數 4 堂");
    expect(initialPeriodGrantNote("quarterly")).toBe("新學生加入：本期季費堂數 12 堂");
  });
});
