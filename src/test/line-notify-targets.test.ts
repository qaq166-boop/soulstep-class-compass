import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { Database } from "@/integrations/supabase/types";
import {
  getLeaveTarget,
  getMakeupBookingTarget,
  getMakeupCancelTarget,
  getPracticeCancelTarget,
  getPracticeSlotTarget,
  getPracticeTemplateTarget,
} from "@/lib/line-notify-targets.server";
import { createFakeSupabase } from "./fake-supabase";

const STUDENT = { id: "kid-1", name: "小黑", class_name: "初階班", line_user_id: "U123" };
const UNBOUND_STUDENT = { id: "kid-2", name: "小白", class_name: null, line_user_id: null };

const asClient = (db: ReturnType<typeof createFakeSupabase>) =>
  db as unknown as SupabaseClient<Database>;

function seedDb() {
  return createFakeSupabase({
    students: [STUDENT, UNBOUND_STUDENT],
    class_sessions: [
      {
        id: "session-1",
        class_date: "2026-12-26",
        start_time: "15:00:00",
        end_time: "16:00:00",
        student: { ...STUDENT },
      },
    ],
    makeup_slots: [
      {
        id: "slot-1",
        slot_date: "2027-01-16",
        start_time: "14:00:00",
        end_time: "15:00:00",
        location: "教室A",
      },
    ],
    makeup_bookings: [
      {
        id: "booking-1",
        student: { ...STUDENT },
        slot: {
          slot_date: "2027-01-16",
          start_time: "14:00:00",
          end_time: "15:00:00",
          location: "教室A",
        },
      },
    ],
    practice_slots: [
      {
        id: "pslot-1",
        slot_date: "2026-12-26",
        start_time: "15:00:00",
        end_time: "16:00:00",
        location: null,
      },
    ],
    practice_slot_templates: [
      {
        id: "ptemplate-1",
        weekday: 6,
        start_time: "15:00:00",
        end_time: "16:00:00",
        location: "教室A",
      },
    ],
    practice_bookings: [
      {
        id: "pbooking-1",
        booking_type: "one_off",
        student: { ...STUDENT },
        slot: {
          slot_date: "2026-12-26",
          start_time: "15:00:00",
          end_time: "16:00:00",
          location: null,
        },
        template: null,
      },
      {
        id: "pbooking-2",
        booking_type: "recurring",
        student: { ...STUDENT },
        slot: null,
        template: {
          weekday: 6,
          start_time: "15:00:00",
          end_time: "16:00:00",
          location: "教室A",
        },
      },
    ],
  });
}

describe("notify targets", () => {
  it("leave: reads the session, its student and the bound LINE ID", async () => {
    const target = await getLeaveTarget(asClient(seedDb()), "session-1");
    expect(target).toEqual({
      lineUserId: "U123",
      studentName: "小黑",
      className: "初階班",
      date: "2026-12-26",
      startTime: "15:00:00",
      endTime: "16:00:00",
    });
  });

  it("makeup booked: reads the slot and the student", async () => {
    const target = await getMakeupBookingTarget(asClient(seedDb()), "slot-1", "kid-1");
    expect(target).toEqual({
      lineUserId: "U123",
      studentName: "小黑",
      className: "初階班",
      date: "2027-01-16",
      startTime: "14:00:00",
      endTime: "15:00:00",
      location: "教室A",
    });
  });

  it("makeup cancelled: reads the booking with its student and slot", async () => {
    const target = await getMakeupCancelTarget(asClient(seedDb()), "booking-1");
    expect(target).toEqual({
      lineUserId: "U123",
      studentName: "小黑",
      className: "初階班",
      date: "2027-01-16",
      startTime: "14:00:00",
      endTime: "15:00:00",
      location: "教室A",
    });
  });

  it("practice booked (one-off): reads the slot and the student", async () => {
    const target = await getPracticeSlotTarget(asClient(seedDb()), "pslot-1", "kid-1");
    expect(target).toEqual({
      lineUserId: "U123",
      studentName: "小黑",
      className: "初階班",
      date: "2026-12-26",
      startTime: "15:00:00",
      endTime: "16:00:00",
      location: null,
    });
  });

  it("practice booked (fixed weekly): reads the template and the student", async () => {
    const target = await getPracticeTemplateTarget(asClient(seedDb()), "ptemplate-1", "kid-1");
    expect(target).toEqual({
      lineUserId: "U123",
      studentName: "小黑",
      className: "初階班",
      weekday: 6,
      startTime: "15:00:00",
      endTime: "16:00:00",
      location: "教室A",
    });
  });

  it("practice cancelled: one-off returns the slot, recurring returns the template", async () => {
    const db = seedDb();
    expect(await getPracticeCancelTarget(asClient(db), "pbooking-1")).toEqual({
      lineUserId: "U123",
      studentName: "小黑",
      className: "初階班",
      isRecurring: false,
      date: "2026-12-26",
      startTime: "15:00:00",
      endTime: "16:00:00",
      location: null,
    });
    expect(await getPracticeCancelTarget(asClient(db), "pbooking-2")).toEqual({
      lineUserId: "U123",
      studentName: "小黑",
      className: "初階班",
      isRecurring: true,
      weekday: 6,
      startTime: "15:00:00",
      endTime: "16:00:00",
      location: "教室A",
    });
  });

  it("an unbound student still returns a target with a null LINE ID (caller skips)", async () => {
    const target = await getMakeupBookingTarget(asClient(seedDb()), "slot-1", "kid-2");
    expect(target?.lineUserId).toBeNull();
    expect(target?.studentName).toBe("小白");
    expect(target?.className).toBeNull();
  });

  it("a missing row returns null instead of throwing", async () => {
    const db = seedDb();
    expect(await getLeaveTarget(asClient(db), "no-such-session")).toBeNull();
    expect(await getMakeupBookingTarget(asClient(db), "no-such-slot", "kid-1")).toBeNull();
    expect(await getMakeupCancelTarget(asClient(db), "no-such-booking")).toBeNull();
    expect(await getPracticeCancelTarget(asClient(db), "no-such-booking")).toBeNull();
  });
});
