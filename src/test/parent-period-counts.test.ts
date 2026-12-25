import { describe, expect, it } from "vitest";
import {
  formatPeriodRange,
  periodBoundsForMonth,
  periodClassCounts,
  type SessionStatus,
} from "@/lib/class-calendar";

const session = (class_date: string, status: SessionStatus) => ({ class_date, status });

describe("家長頁期別：看哪個月就顯示那個月的所屬週期", () => {
  it("月費看的月份固定在該月 28 號結束的那一期", () => {
    expect(periodBoundsForMonth("monthly", "2026-12")).toEqual({
      start: "2026-11-29",
      end: "2026-12-28",
    });
    expect(periodBoundsForMonth("monthly", "2027-01")).toEqual({
      start: "2026-12-29",
      end: "2027-01-28",
    });
    expect(periodBoundsForMonth("monthly", "2027-02")).toEqual({
      start: "2027-01-29",
      end: "2027-02-28",
    });
    // 2 月沒有 29 號：看 3 月時是 3/1–3/28 那期。
    expect(periodBoundsForMonth("monthly", "2027-03")).toEqual({
      start: "2027-03-01",
      end: "2027-03-28",
    });
  });

  it("季費看的月份屬於整季（到 3、6、9、12 月的 28 號）", () => {
    expect(periodBoundsForMonth("quarterly", "2026-12")).toEqual({
      start: "2026-09-29",
      end: "2026-12-28",
    });
    expect(periodBoundsForMonth("quarterly", "2027-01")).toEqual({
      start: "2026-12-29",
      end: "2027-03-28",
    });
    expect(periodBoundsForMonth("quarterly", "2027-02")).toEqual({
      start: "2026-12-29",
      end: "2027-03-28",
    });
    expect(periodBoundsForMonth("quarterly", "2027-04")).toEqual({
      start: "2027-03-29",
      end: "2027-06-28",
    });
  });

  it("小黑（月費）看 2026 年 12 月：11/29–12/28 這期 4 堂都用完", () => {
    const bounds = periodBoundsForMonth("monthly", "2026-12");
    const counts = periodClassCounts(
      "monthly",
      [
        session("2026-12-05", "attended"),
        session("2026-12-12", "attended"),
        session("2026-12-19", "attended"),
        session("2026-12-26", "makeup_completed"),
      ],
      bounds,
    );
    expect(bounds).toEqual({ start: "2026-11-29", end: "2026-12-28" });
    expect(counts).toEqual({
      start: "2026-11-29",
      end: "2026-12-28",
      total: 4,
      used: 4,
      remaining: 0,
      scheduled: 4,
    });
  });

  it("小黑（月費）看 2027 年 1 月：12/29–1/28 這期", () => {
    const bounds = periodBoundsForMonth("monthly", "2027-01");
    // 1/2 與 1/9 都已補課完成、1/17 與 1/24 還沒上，所以已用 2 堂、剩 2 堂。
    // 注意：任務原先寫的是「已用 1、剩 3（只有 1/10 補課）」，那是目前全域
    // balance/used_classes 的數字；但 1 月這期實際有兩堂已補課（1/2 經 1/3 補課、
    // 1/9 經 1/10 補課），按課表算應為已用 2、剩 2。若現場 1/2 那筆補課扣堂
    // 有另外的處理，請再確認，勿直接改這個測試來湊數字。
    const counts = periodClassCounts(
      "monthly",
      [
        session("2027-01-02", "makeup_completed"),
        session("2027-01-09", "makeup_completed"),
        session("2027-01-17", "scheduled"),
        session("2027-01-24", "scheduled"),
      ],
      bounds,
    );
    expect(bounds).toEqual({ start: "2026-12-29", end: "2027-01-28" });
    expect(counts).toEqual({
      start: "2026-12-29",
      end: "2027-01-28",
      total: 4,
      used: 2,
      remaining: 2,
      scheduled: 4,
    });
  });

  it("季費學生看 12/29–3/28 這季：12 堂裡用了 2 堂", () => {
    const bounds = periodBoundsForMonth("quarterly", "2027-01");
    const counts = periodClassCounts(
      "quarterly",
      [
        session("2027-01-02", "attended"),
        session("2027-01-09", "makeup_completed"),
        session("2027-01-16", "scheduled"),
        session("2027-01-23", "scheduled"),
        session("2027-01-30", "scheduled"),
        session("2027-02-06", "scheduled"),
        session("2027-02-13", "scheduled"),
        session("2027-02-20", "scheduled"),
        session("2027-02-27", "scheduled"),
        session("2027-03-06", "scheduled"),
        session("2027-03-13", "scheduled"),
        session("2027-03-20", "scheduled"),
      ],
      bounds,
    );
    expect(bounds).toEqual({ start: "2026-12-29", end: "2027-03-28" });
    expect(counts).toEqual({
      start: "2026-12-29",
      end: "2027-03-28",
      total: 12,
      used: 2,
      remaining: 10,
      scheduled: 12,
    });
  });

  it("不算下期的課，也不把請假、未到、停課算成已用", () => {
    const bounds = periodBoundsForMonth("monthly", "2026-12");
    const counts = periodClassCounts(
      "monthly",
      [
        session("2026-12-05", "attended"),
        session("2026-12-12", "leave_approved"),
        session("2026-12-19", "absent"),
        session("2026-12-26", "cancelled"),
        session("2026-12-29", "attended"),
        session("2026-11-28", "attended"),
      ],
      bounds,
    );
    expect(counts.used).toBe(1);
    expect(counts.remaining).toBe(3);
  });

  it("期別顯示：同年只寫月日，跨年寫出年份", () => {
    expect(formatPeriodRange("2026-11-29", "2026-12-28")).toBe("11/29–12/28");
    expect(formatPeriodRange("2026-12-29", "2027-03-28")).toBe("2026/12/29–2027/3/28");
  });
});
