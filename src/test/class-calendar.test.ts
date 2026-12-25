import { describe, expect, it } from "vitest";
import { makeupsByDate } from "@/lib/class-calendar";

const booking = (id: string, status: Parameters<typeof makeupsByDate>[0][number]["status"], date: string, time = "18:00:00", student = "s1") => ({
  id,
  student_id: student,
  status,
  slot: { slot_date: date, start_time: time },
});

describe("makeupsByDate", () => {
  it("puts pending, approved and completed makeups on their slot date", () => {
    const map = makeupsByDate(
      [booking("a", "pending", "2027-01-08"), booking("b", "approved", "2027-01-08", "10:00:00"), booking("c", "completed", "2027-01-15")],
      "s1",
    );
    expect(map.get("2027-01-08")?.map((item) => item.id)).toEqual(["b", "a"]);
    expect(map.get("2027-01-15")?.map((item) => item.id)).toEqual(["c"]);
  });

  it("leaves cancelled and rejected makeups off the calendar", () => {
    const map = makeupsByDate([booking("a", "cancelled", "2027-01-08"), booking("b", "rejected", "2027-01-09")], "s1");
    expect(map.size).toBe(0);
  });

  it("shows only the selected student's makeups", () => {
    const map = makeupsByDate([booking("a", "approved", "2027-01-08", "18:00:00", "s2")], "s1");
    expect(map.size).toBe(0);
  });
});
