import { describe, expect, it } from "vitest";
import {
  LINK_CODE_ALPHABET,
  generateLineLinkCode,
  isLineLinkCodeShape,
  normalizeLineLinkCode,
} from "@/lib/line-link-code";

describe("generateLineLinkCode", () => {
  it("makes six characters from the no-look-alike alphabet", () => {
    const code = generateLineLinkCode();
    expect(code).toHaveLength(6);
    for (const char of code) expect(LINK_CODE_ALPHABET).toContain(char);
    expect(code).not.toMatch(/[01IO]/);
  });

  it("makes a different code each time", () => {
    const codes = new Set(Array.from({ length: 100 }, () => generateLineLinkCode()));
    expect(codes.size).toBeGreaterThan(95);
  });
});

describe("normalizeLineLinkCode / isLineLinkCodeShape", () => {
  it("trims spaces and uppercases, so a parent's typing still matches", () => {
    expect(normalizeLineLinkCode(" abc 234 ")).toBe("ABC234");
    expect(normalizeLineLinkCode("abc234")).toBe("ABC234");
    expect(isLineLinkCodeShape(" abc 234 ")).toBe(true);
    expect(isLineLinkCodeShape("abc234")).toBe(true);
  });

  it("rejects anything that is not exactly six code characters", () => {
    expect(isLineLinkCodeShape("ABC23")).toBe(false);
    expect(isLineLinkCodeShape("ABC2345")).toBe(false);
    expect(isLineLinkCodeShape("ABC23!")).toBe(false);
    // 1 and O are not in the alphabet (look-alikes), so they never form a code.
    expect(isLineLinkCodeShape("ABC123")).toBe(false);
    expect(isLineLinkCodeShape("ABCO23")).toBe(false);
    expect(isLineLinkCodeShape("你好")).toBe(false);
    expect(isLineLinkCodeShape("今天天氣很好")).toBe(false);
    expect(isLineLinkCodeShape("")).toBe(false);
  });
});
