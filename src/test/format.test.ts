import { describe, expect, it } from "vitest";
import {
  displayPhone,
  isValidDateString,
  normalizeTaiwanMobile,
  slotDisplayStatus,
} from "@/lib/format";

describe("normalizeTaiwanMobile", () => {
  it("accepts the common ways a Taiwan mobile number is written", () => {
    expect(normalizeTaiwanMobile("0912345678")).toBe("886912345678");
    expect(normalizeTaiwanMobile("0912-345-678")).toBe("886912345678");
    expect(normalizeTaiwanMobile("+886 912 345 678")).toBe("886912345678");
  });

  it("rejects anything that is not a Taiwan mobile number", () => {
    expect(normalizeTaiwanMobile("0223456789")).toBeNull();
    expect(normalizeTaiwanMobile("091234567")).toBeNull();
    expect(normalizeTaiwanMobile("09123456789")).toBeNull();
    expect(normalizeTaiwanMobile("abc")).toBeNull();
    expect(normalizeTaiwanMobile("")).toBeNull();
  });

  it("shows stored numbers in the local format", () => {
    expect(displayPhone("886912345678")).toBe("0912-345-678");
  });
});

describe("slotDisplayStatus", () => {
  it("shows an open slot as full once every seat is booked", () => {
    expect(slotDisplayStatus({ status: "open", booked_count: 1, capacity: 1 })).toBe("full");
    expect(slotDisplayStatus({ status: "open", booked_count: 3, capacity: 3 })).toBe("full");
  });

  it("keeps an open slot open while seats remain", () => {
    expect(slotDisplayStatus({ status: "open", booked_count: 0, capacity: 1 })).toBe("open");
    expect(slotDisplayStatus({ status: "open", booked_count: 1, capacity: 3 })).toBe("open");
  });

  it("keeps the stored label for closed and cancelled slots even when full", () => {
    expect(slotDisplayStatus({ status: "closed", booked_count: 1, capacity: 1 })).toBe("closed");
    expect(slotDisplayStatus({ status: "cancelled", booked_count: 1, capacity: 1 })).toBe(
      "cancelled",
    );
  });
});

describe("isValidDateString", () => {
  it("accepts real dates written as YYYY-MM-DD", () => {
    expect(isValidDateString("2027-01-15")).toBe(true);
    expect(isValidDateString("2024-02-29")).toBe(true);
    expect(isValidDateString("2026-12-31")).toBe(true);
  });

  it("rejects impossible days and wrong shapes", () => {
    expect(isValidDateString("2027-02-30")).toBe(false);
    expect(isValidDateString("2027-02-29")).toBe(false);
    expect(isValidDateString("2027-13-01")).toBe(false);
    expect(isValidDateString("2027-00-10")).toBe(false);
    expect(isValidDateString("2027-01-00")).toBe(false);
    expect(isValidDateString("2027-01-32")).toBe(false);
    expect(isValidDateString("2027/01/15")).toBe(false);
    expect(isValidDateString("2027-1-5")).toBe(false);
    expect(isValidDateString("0007-12-25")).toBe(true);
    expect(isValidDateString("")).toBe(false);
    expect(isValidDateString("2027-01")).toBe(false);
  });
});
