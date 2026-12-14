import { describe, expect, it } from "vitest";
import { displayPhone, normalizeTaiwanMobile } from "@/lib/format";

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
