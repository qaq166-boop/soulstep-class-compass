import { describe, expect, it } from "vitest";
import { periodBounds, periodEnd } from "@/lib/class-calendar";

const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

describe("計費週期：每月 29 號到下個月 28 號", () => {
  it("月費一期是 29 號到下個月 28 號", () => {
    expect(periodBounds("monthly", "2026-12-25")).toEqual({ start: "2026-11-29", end: "2026-12-28" });
    expect(periodBounds("monthly", "2026-12-28")).toEqual({ start: "2026-11-29", end: "2026-12-28" });
    expect(periodBounds("monthly", "2026-12-29")).toEqual({ start: "2026-12-29", end: "2027-01-28" });
    expect(periodBounds("monthly", "2027-01-28")).toEqual({ start: "2026-12-29", end: "2027-01-28" });
    expect(periodEnd("monthly", "2027-01-30")).toBe("2027-02-28");
  });
  it("2 月沒有 29 號時，下一期從 3/1 開始；閏年從 2/29 開始", () => {
    expect(periodBounds("monthly", "2027-02-28")).toEqual({ start: "2027-01-29", end: "2027-02-28" });
    expect(periodBounds("monthly", "2027-03-01")).toEqual({ start: "2027-03-01", end: "2027-03-28" });
    expect(periodBounds("monthly", "2027-03-29")).toEqual({ start: "2027-03-29", end: "2027-04-28" });
    expect(periodBounds("monthly", "2028-02-29")).toEqual({ start: "2028-02-29", end: "2028-03-28" });
  });
  it("季費一季是三期，到 3、6、9、12 月的 28 號", () => {
    expect(periodBounds("quarterly", "2026-12-25")).toEqual({ start: "2026-09-29", end: "2026-12-28" });
    expect(periodBounds("quarterly", "2026-12-29")).toEqual({ start: "2026-12-29", end: "2027-03-28" });
    expect(periodBounds("quarterly", "2027-02-28")).toEqual({ start: "2026-12-29", end: "2027-03-28" });
    expect(periodBounds("quarterly", "2027-03-29")).toEqual({ start: "2027-03-29", end: "2027-06-28" });
    expect(periodBounds("quarterly", "2027-09-28")).toEqual({ start: "2027-06-29", end: "2027-09-28" });
  });
  it("週期不重疊、不漏日（2026–2029 每一天）", () => {
    for (const plan of ["monthly", "quarterly"] as const) {
      let day = "2026-01-01";
      let current = periodBounds(plan, day);
      while (day < "2029-12-31") {
        expect(current.start <= day && day <= current.end).toBe(true);
        const tomorrow = nextDay(day);
        const next = periodBounds(plan, tomorrow);
        if (day === current.end) expect(next.start).toBe(tomorrow);
        else expect(next).toEqual(current);
        day = tomorrow;
        current = next;
      }
    }
  });
});
