import { describe, expect, it } from "vitest";
import {
  PRACTICE_BOOKING_STATUS_LABEL,
  PRACTICE_BOOKING_TYPE_LABEL,
  PRACTICE_SLOT_STATUS_LABEL,
  activePracticeBookings,
  findOneOffPracticeBooking,
  findRecurringPracticeBooking,
  hasRecurringPracticeBooking,
  isActivePracticeBooking,
  isBookablePracticeSlot,
  practiceSlotDisplayStatus,
  remainingPracticeSeats,
} from "@/lib/practice-slots";

const bookings = [
  {
    id: "one",
    booking_type: "one_off",
    status: "confirmed",
    slot_id: "s1",
    template_id: null,
    student_id: "kid",
  },
  {
    id: "weekly",
    booking_type: "recurring",
    status: "confirmed",
    slot_id: null,
    template_id: "t1",
    student_id: "kid",
  },
  {
    id: "gone",
    booking_type: "one_off",
    status: "cancelled",
    slot_id: "s2",
    template_id: null,
    student_id: "kid",
  },
  {
    id: "other-kid",
    booking_type: "one_off",
    status: "confirmed",
    slot_id: "s1",
    template_id: null,
    student_id: "sibling",
  },
] as const;

describe("practice labels", () => {
  it("slot, booking type and booking status labels are in Traditional Chinese", () => {
    expect(PRACTICE_SLOT_STATUS_LABEL).toEqual({
      open: "開放預約",
      full: "已額滿",
      cancelled: "已取消",
    });
    expect(PRACTICE_BOOKING_TYPE_LABEL).toEqual({ one_off: "單次", recurring: "固定每週" });
    expect(PRACTICE_BOOKING_STATUS_LABEL).toEqual({ confirmed: "已確認", cancelled: "已取消" });
  });
});

describe("practiceSlotDisplayStatus", () => {
  it("an open slot with seats left shows as open", () => {
    expect(practiceSlotDisplayStatus({ status: "open", booked_count: 1, capacity: 3 })).toBe(
      "open",
    );
  });

  it("an open slot with every seat booked shows as full", () => {
    expect(practiceSlotDisplayStatus({ status: "open", booked_count: 3, capacity: 3 })).toBe(
      "full",
    );
    expect(practiceSlotDisplayStatus({ status: "open", booked_count: 4, capacity: 3 })).toBe(
      "full",
    );
  });

  it("a cancelled slot stays cancelled even with bookings on it", () => {
    expect(practiceSlotDisplayStatus({ status: "cancelled", booked_count: 1, capacity: 3 })).toBe(
      "cancelled",
    );
  });
});

describe("remainingPracticeSeats", () => {
  it("counts the seats left and never goes below zero", () => {
    expect(remainingPracticeSeats({ capacity: 5, booked_count: 2 })).toBe(3);
    expect(remainingPracticeSeats({ capacity: 2, booked_count: 2 })).toBe(0);
    expect(remainingPracticeSeats({ capacity: 2, booked_count: 5 })).toBe(0);
  });
});

describe("isBookablePracticeSlot", () => {
  const open = { status: "open", slot_date: "2027-01-15", booked_count: 1, capacity: 3 } as const;
  it("an open future slot with seats left is bookable, including today", () => {
    expect(isBookablePracticeSlot(open, "2027-01-10")).toBe(true);
    expect(isBookablePracticeSlot(open, "2027-01-15")).toBe(true);
  });

  it("a past, cancelled or full slot is not bookable", () => {
    expect(isBookablePracticeSlot(open, "2027-01-16")).toBe(false);
    expect(isBookablePracticeSlot({ ...open, status: "cancelled" }, "2027-01-10")).toBe(false);
    expect(isBookablePracticeSlot({ ...open, status: "full" }, "2027-01-10")).toBe(false);
    expect(isBookablePracticeSlot({ ...open, booked_count: 3 }, "2027-01-10")).toBe(false);
  });
});

describe("activePracticeBookings", () => {
  it("only confirmed bookings count as the student's", () => {
    expect(isActivePracticeBooking({ status: "confirmed" })).toBe(true);
    expect(isActivePracticeBooking({ status: "cancelled" })).toBe(false);
    expect(activePracticeBookings([...bookings]).map((b) => b.id)).toEqual([
      "one",
      "weekly",
      "other-kid",
    ]);
  });
});

describe("finding the student's practice bookings", () => {
  it("finds the confirmed one-off booking on a slot, and nothing else", () => {
    expect(findOneOffPracticeBooking([...bookings], "s1", "kid")?.id).toBe("one");
    expect(findOneOffPracticeBooking([...bookings], "s2", "kid")).toBeUndefined();
    expect(findOneOffPracticeBooking([...bookings], "s1", "stranger")).toBeUndefined();
  });

  it("finds the confirmed recurring booking on a template, and nothing else", () => {
    expect(findRecurringPracticeBooking([...bookings], "t1", "kid")?.id).toBe("weekly");
    expect(findRecurringPracticeBooking([...bookings], "t2", "kid")).toBeUndefined();
    expect(findRecurringPracticeBooking([...bookings], "t1", "sibling")).toBeUndefined();
  });

  it("a slot from a template the student fixed-booked is covered by the recurring booking", () => {
    expect(hasRecurringPracticeBooking([...bookings], "t1", "kid")).toBe(true);
    expect(hasRecurringPracticeBooking([...bookings], "t2", "kid")).toBe(false);
    expect(hasRecurringPracticeBooking([...bookings], null, "kid")).toBe(false);
    expect(hasRecurringPracticeBooking([...bookings], "t1", "sibling")).toBe(false);
  });
});
