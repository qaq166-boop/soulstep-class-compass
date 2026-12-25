import { describe, expect, it } from "vitest";
import { displayPhone, normalizeTaiwanMobile, slotDisplayStatus } from "@/lib/format";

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
