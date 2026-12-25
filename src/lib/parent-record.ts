import type { Database } from "@/integrations/supabase/types";

type SessionStatus = Database["public"]["Enums"]["class_session_status"];
type BookingStatus = Database["public"]["Enums"]["booking_status"];

/** One line on the parent class record: a class attended, a makeup completed, or a leave taken. */
export type ParentRecordKind = "class" | "makeup" | "leave";

export type ParentRecordEntry = {
  kind: ParentRecordKind;
  date: string;
  startTime: string;
  endTime: string;
  location: string | null;
  /** A leave that was later made up (the session's status is makeup_completed). */
  madeUp?: boolean;
};

export const RECORD_KIND_LABEL: Record<ParentRecordKind, string> = {
  class: "上課",
  makeup: "補課",
  leave: "請假",
};

export type ParentRecordSession = {
  id: string;
  class_date: string;
  start_time: string;
  end_time: string;
  location: string | null;
  status: SessionStatus;
};

export type ParentRecordBooking = {
  id: string;
  status: BookingStatus;
  slot: { slot_date: string; start_time: string; end_time: string; location: string | null } | null;
};

/** Sessions that mean the child missed the regular class that day (a makeup_completed one was made up later). */
const LEAVE_STATUSES: SessionStatus[] = ["leave_requested", "leave_approved", "makeup_completed"];

/**
 * Merges a student's class sessions and makeup bookings into one record, newest first.
 * Only attended classes, completed makeup classes, and leaves appear; scheduled, absent and
 * cancelled sessions and non-completed bookings are not time records the parent record shows.
 */
export function buildParentRecord(
  sessions: ParentRecordSession[],
  bookings: ParentRecordBooking[],
): ParentRecordEntry[] {
  const entries: ParentRecordEntry[] = [];
  for (const session of sessions) {
    if (session.status === "attended") {
      entries.push({
        kind: "class",
        date: session.class_date,
        startTime: session.start_time,
        endTime: session.end_time,
        location: session.location,
      });
    } else if (LEAVE_STATUSES.includes(session.status)) {
      entries.push({
        kind: "leave",
        date: session.class_date,
        startTime: session.start_time,
        endTime: session.end_time,
        location: session.location,
        madeUp: session.status === "makeup_completed",
      });
    }
  }
  for (const booking of bookings) {
    if (booking.status === "completed" && booking.slot) {
      entries.push({
        kind: "makeup",
        date: booking.slot.slot_date,
        startTime: booking.slot.start_time,
        endTime: booking.slot.end_time,
        location: booking.slot.location,
      });
    }
  }
  entries.sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    if (a.startTime !== b.startTime) return a.startTime < b.startTime ? 1 : -1;
    return 0;
  });
  return entries;
}
