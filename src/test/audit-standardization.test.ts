import { describe, expect, it } from "vitest";
import { findDuplicateSchedule, periodClassCounts, type BillingPlan } from "@/lib/class-calendar";
import {
  findDuplicateSlotTemplate,
  latestMakeupDeduction,
  refundedClasses,
  type SlotTemplateLike,
} from "@/lib/makeup-slots";

const session = (
  date: string,
  status: Parameters<typeof periodClassCounts>[1][number]["status"],
) => ({
  class_date: date,
  status,
});

describe("periodClassCounts scheduled count", () => {
  const bounds = { start: "2026-11-29", end: "2026-12-28" };
  const plan: BillingPlan = "monthly";

  it("counts every class day except cancelled ones as scheduled", () => {
    const counts = periodClassCounts(
      plan,
      [
        session("2026-12-05", "scheduled"),
        session("2026-12-12", "leave_requested"),
        session("2026-12-19", "attended"),
        session("2026-12-26", "absent"),
        session("2026-12-26", "cancelled"),
      ],
      bounds,
    );
    expect(counts.scheduled).toBe(4);
    expect(counts.used).toBe(1);
    expect(counts.total).toBe(4);
    expect(counts.remaining).toBe(3);
  });

  it("a made-up leave still counts as a scheduled class day", () => {
    const counts = periodClassCounts(plan, [session("2026-12-05", "makeup_completed")], bounds);
    expect(counts.scheduled).toBe(1);
    expect(counts.used).toBe(1);
  });

  it("sessions outside the period do not count as scheduled or used", () => {
    const counts = periodClassCounts(
      plan,
      [session("2026-12-29", "attended"), session("2026-11-28", "scheduled")],
      bounds,
    );
    expect(counts.scheduled).toBe(0);
    expect(counts.used).toBe(0);
  });

  it("a student who joined mid-period can have fewer scheduled than the plan grants", () => {
    const counts = periodClassCounts(plan, [session("2026-12-26", "scheduled")], bounds);
    expect(counts.total).toBe(4);
    expect(counts.scheduled).toBe(1);
  });
});

describe("findDuplicateSchedule", () => {
  const existing = [
    { weekday: 6, start_time: "14:00:00", end_time: "15:00:00", effective_from: "2026-12-01" },
  ];
  const candidate = {
    weekday: 6,
    start_time: "14:00:00",
    end_time: "15:00:00",
    effective_from: "2026-12-01",
  };

  it("finds an exact duplicate fixed time", () => {
    expect(findDuplicateSchedule(existing, candidate)).toEqual(existing[0]);
  });

  it("a later effective date is a new time, not a duplicate", () => {
    expect(
      findDuplicateSchedule(existing, { ...candidate, effective_from: "2027-01-01" }),
    ).toBeUndefined();
  });

  it("a different time or weekday is not a duplicate", () => {
    expect(
      findDuplicateSchedule(existing, { ...candidate, start_time: "15:00:00" }),
    ).toBeUndefined();
    expect(findDuplicateSchedule(existing, { ...candidate, weekday: 5 })).toBeUndefined();
  });

  it("an empty list has no duplicate", () => {
    expect(findDuplicateSchedule([], candidate)).toBeUndefined();
  });
});

describe("findDuplicateSlotTemplate", () => {
  const template: SlotTemplateLike = {
    weekday: 5,
    start_time: "15:00:00",
    end_time: "16:00:00",
    class_name: "初階班",
    location: "教室 A",
  };
  const existing = [template];
  const candidate: SlotTemplateLike = { ...template };

  it("finds an exact duplicate template", () => {
    expect(findDuplicateSlotTemplate(existing, candidate)).toEqual(existing[0]);
  });

  it("a different class or location is not a duplicate", () => {
    expect(
      findDuplicateSlotTemplate(existing, { ...candidate, class_name: "入門班" }),
    ).toBeUndefined();
    expect(
      findDuplicateSlotTemplate(existing, { ...candidate, location: "教室 B" }),
    ).toBeUndefined();
  });

  it("capacity is not part of the match: change the template instead of adding one", () => {
    expect(findDuplicateSlotTemplate(existing, candidate)).toBeDefined();
  });

  it("a class-less template only duplicates another class-less one", () => {
    const open = { ...candidate, class_name: null, location: null };
    expect(findDuplicateSlotTemplate([open], open)).toEqual(open);
    expect(findDuplicateSlotTemplate(existing, open)).toBeUndefined();
  });
});

describe("latestMakeupDeduction and refundedClasses", () => {
  const txns = [
    { type: "makeup_completed", amount: -1, balance_after: 3, created_at: "2026-12-20T10:00:00Z" },
    { type: "reversal", amount: 1, balance_after: 4, created_at: "2026-12-21T10:00:00Z" },
    { type: "makeup_completed", amount: -2, balance_after: 2, created_at: "2026-12-22T10:00:00Z" },
  ];

  it("returns the latest makeup_completed record, not the first", () => {
    expect(latestMakeupDeduction(txns)?.amount).toBe(-2);
    expect(latestMakeupDeduction(txns)?.balance_after).toBe(2);
  });

  it("ignores other transaction types", () => {
    expect(
      latestMakeupDeduction([
        { type: "add", amount: 4, balance_after: 4, created_at: "2026-12-01T10:00:00Z" },
      ]),
    ).toBeUndefined();
  });

  it("refunds the live deduction, not the current rule", () => {
    expect(refundedClasses(txns, 1)).toBe(2);
  });

  it("falls back to the current rule only when no deduction record exists", () => {
    expect(refundedClasses([], 1)).toBe(1);
  });

  it("a zero deduction refunds zero, it does not fall back to the rule", () => {
    expect(
      refundedClasses(
        [
          {
            type: "makeup_completed",
            amount: 0,
            balance_after: 4,
            created_at: "2026-12-20T10:00:00Z",
          },
        ],
        1,
      ),
    ).toBe(0);
  });
});
