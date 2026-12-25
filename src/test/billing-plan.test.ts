import { describe, expect, it } from "vitest";
import { periodEnd } from "@/lib/class-calendar";

describe("方案到期日", () => {
  it("月費到當月月底", () => {
    expect(periodEnd("monthly", "2026-12")).toBe("2026-12-31");
    expect(periodEnd("monthly", "2027-02")).toBe("2027-02-28");
  });
  it("季費到當季季底（日曆季）", () => {
    expect(periodEnd("quarterly", "2026-10")).toBe("2026-12-31");
    expect(periodEnd("quarterly", "2027-01")).toBe("2027-03-31");
    expect(periodEnd("quarterly", "2027-05")).toBe("2027-06-30");
    expect(periodEnd("quarterly", "2027-09")).toBe("2027-09-30");
  });
});
