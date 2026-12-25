import type { Database } from "@/integrations/supabase/types";

type PracticeSlotStatus = Database["public"]["Enums"]["practice_slot_status"];
type PracticeBookingType = Database["public"]["Enums"]["practice_booking_type"];
type PracticeBookingStatus = Database["public"]["Enums"]["practice_booking_status"];

/** Practice never deducts classes, so its statuses are separate from makeup bookings. */
export const PRACTICE_SLOT_STATUS_LABEL: Record<PracticeSlotStatus, string> = {
  open: "開放預約",
  full: "已額滿",
  cancelled: "已取消",
};

export const PRACTICE_BOOKING_TYPE_LABEL: Record<PracticeBookingType, string> = {
  one_off: "單次",
  recurring: "固定每週",
};

export const PRACTICE_BOOKING_STATUS_LABEL: Record<PracticeBookingStatus, string> = {
  confirmed: "已確認",
  cancelled: "已取消",
};

/** A slot stored as open is shown as full once every seat is booked; cancelled stays cancelled. */
export type PracticeSlotDisplayStatus = PracticeSlotStatus;

export function practiceSlotDisplayStatus(slot: {
  status: PracticeSlotStatus;
  booked_count: number;
  capacity: number;
}): PracticeSlotDisplayStatus {
  if (slot.status === "open" && slot.booked_count >= slot.capacity) return "full";
  return slot.status;
}

export function remainingPracticeSeats(slot: { capacity: number; booked_count: number }): number {
  return Math.max(0, slot.capacity - slot.booked_count);
}

/** Whether a parent can still book this slot: open, today or later, and seats left. */
export function isBookablePracticeSlot(
  slot: {
    status: PracticeSlotStatus;
    slot_date: string;
    booked_count: number;
    capacity: number;
  },
  today: string,
): boolean {
  return slot.status === "open" && slot.slot_date >= today && slot.booked_count < slot.capacity;
}

export type PracticeBookingLike = {
  id: string;
  booking_type: PracticeBookingType;
  status: PracticeBookingStatus;
  slot_id: string | null;
  template_id: string | null;
  student_id: string;
};

/** A booking still counts as the student's: confirmed only. */
export function isActivePracticeBooking(booking: { status: PracticeBookingStatus }): boolean {
  return booking.status === "confirmed";
}

export function activePracticeBookings<T extends { status: PracticeBookingStatus }>(
  bookings: T[],
): T[] {
  return bookings.filter(isActivePracticeBooking);
}

/** The student's confirmed one-off booking on this slot, if any. */
export function findOneOffPracticeBooking<T extends PracticeBookingLike>(
  bookings: T[],
  slotId: string,
  studentId: string,
): T | undefined {
  return bookings.find(
    (b) =>
      b.status === "confirmed" &&
      b.booking_type === "one_off" &&
      b.slot_id === slotId &&
      b.student_id === studentId,
  );
}

/** The student's confirmed recurring booking on this template, if any. */
export function findRecurringPracticeBooking<T extends PracticeBookingLike>(
  bookings: T[],
  templateId: string,
  studentId: string,
): T | undefined {
  return bookings.find(
    (b) =>
      b.status === "confirmed" &&
      b.booking_type === "recurring" &&
      b.template_id === templateId &&
      b.student_id === studentId,
  );
}

/**
 * Whether the student already holds a recurring booking whose generated slot this is.
 * The database also rejects a one-off booking in that case, so the button shows the
 * recurring state instead of offering a booking that would fail.
 */
export function hasRecurringPracticeBooking<T extends PracticeBookingLike>(
  bookings: T[],
  templateId: string | null,
  studentId: string,
): boolean {
  if (!templateId) return false;
  return findRecurringPracticeBooking(bookings, templateId, studentId) !== undefined;
}
