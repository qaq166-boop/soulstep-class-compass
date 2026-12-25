import { describe, expect, it } from "vitest";
import {
  addDays,
  defaultGenerateRange,
  slotVisibleForStudent,
  templateLabel,
} from "@/lib/makeup-slots";

describe("slotVisibleForStudent", () => {
  it("a slot with no class set is shown to every student", () => {
    expect(slotVisibleForStudent(null, "入門班")).toBe(true);
    expect(slotVisibleForStudent(null, null)).toBe(true);
    expect(slotVisibleForStudent(undefined, "進階班")).toBe(true);
  });

  it("a slot with a class set is shown only to a student of exactly that class", () => {
    expect(slotVisibleForStudent("入門班", "入門班")).toBe(true);
    expect(slotVisibleForStudent("入門班", "初階班")).toBe(false);
    expect(slotVisibleForStudent("進階班", "入門班")).toBe(false);
  });

  it("a student with no class set only sees slots with no class set", () => {
    expect(slotVisibleForStudent("入門班", null)).toBe(false);
    expect(slotVisibleForStudent("入門班", "")).toBe(false);
    expect(slotVisibleForStudent(null, "")).toBe(true);
  });

  it("the match is an exact string match, not a prefix", () => {
    expect(slotVisibleForStudent("入門班", "入門")).toBe(false);
    expect(slotVisibleForStudent("入門", "入門班")).toBe(false);
  });
});

describe("templateLabel", () => {
  it("labels a template as 每週星期 + time range", () => {
    expect(templateLabel({ weekday: 5, start_time: "17:00:00", end_time: "18:00:00" })).toBe(
      "每週五 17:00–18:00",
    );
    expect(templateLabel({ weekday: 0, start_time: "14:00", end_time: "15:30" })).toBe(
      "每週日 14:00–15:30",
    );
  });
});

describe("addDays", () => {
  it("adds days across month and year boundaries", () => {
    expect(addDays("2026-12-25", 56)).toBe("2027-02-19");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2027-02-28", 1)).toBe("2027-03-01");
  });

  it("handles leap years", () => {
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2028-02-29", 1)).toBe("2028-03-01");
  });
});

describe("defaultGenerateRange", () => {
  it("defaults to today through 8 weeks out", () => {
    expect(defaultGenerateRange("2026-12-25")).toEqual({ from: "2026-12-25", to: "2027-02-19" });
  });
});
