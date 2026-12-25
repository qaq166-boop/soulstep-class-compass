// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  buildParentRecord,
  type ParentRecordBooking,
  type ParentRecordSession,
} from "@/lib/parent-record";

function session(overrides: Partial<ParentRecordSession>): ParentRecordSession {
  return {
    id: "session-1",
    class_date: "2026-12-19",
    start_time: "17:00:00",
    end_time: "18:00:00",
    location: null,
    status: "attended",
    ...overrides,
  };
}

function booking(overrides: Partial<ParentRecordBooking>): ParentRecordBooking {
  return {
    id: "booking-1",
    status: "completed",
    slot: {
      slot_date: "2027-01-10",
      start_time: "14:00:00",
      end_time: "15:00:00",
      location: "教室",
    },
    ...overrides,
  };
}

describe("buildParentRecord", () => {
  it("shows attended classes, completed makeup, and leaves, newest first", () => {
    const record = buildParentRecord(
      [
        session({ id: "attended", class_date: "2026-12-19", status: "attended" }),
        session({ id: "leave", class_date: "2026-12-26", status: "leave_approved" }),
        session({ id: "future", class_date: "2027-01-22", status: "scheduled" }),
        session({ id: "absent", class_date: "2026-12-12", status: "absent" }),
        session({ id: "cancelled", class_date: "2026-12-05", status: "cancelled" }),
      ],
      [
        booking({ id: "done", status: "completed" }),
        booking({ id: "pending", status: "pending" }),
        booking({ id: "approved", status: "approved" }),
      ],
    );
    expect(record.map((entry) => [entry.kind, entry.date])).toEqual([
      ["makeup", "2027-01-10"],
      ["leave", "2026-12-26"],
      ["class", "2026-12-19"],
    ]);
  });

  it("marks a leave that was later made up, and still lists it as a leave", () => {
    const record = buildParentRecord(
      [session({ id: "made-up", class_date: "2026-12-26", status: "makeup_completed" })],
      [booking({ id: "done", status: "completed" })],
    );
    expect(record).toEqual([
      {
        kind: "makeup",
        date: "2027-01-10",
        startTime: "14:00:00",
        endTime: "15:00:00",
        location: "教室",
      },
      {
        kind: "leave",
        date: "2026-12-26",
        startTime: "17:00:00",
        endTime: "18:00:00",
        location: null,
        madeUp: true,
      },
    ]);
  });

  it("ignores a completed booking whose slot is gone", () => {
    const record = buildParentRecord(
      [],
      [booking({ id: "gone", status: "completed", slot: null })],
    );
    expect(record).toEqual([]);
  });

  it("orders same-day entries by start time, latest first", () => {
    const record = buildParentRecord(
      [
        session({
          id: "morning",
          class_date: "2026-12-19",
          start_time: "10:00:00",
          end_time: "11:00:00",
          status: "attended",
        }),
        session({
          id: "evening",
          class_date: "2026-12-19",
          start_time: "17:00:00",
          end_time: "18:00:00",
          status: "leave_requested",
        }),
      ],
      [],
    );
    expect(record.map((entry) => entry.kind)).toEqual(["leave", "class"]);
  });

  it("returns an empty record when there is nothing to show", () => {
    expect(buildParentRecord([], [])).toEqual([]);
  });
});
