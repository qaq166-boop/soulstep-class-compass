import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  formatLineDate,
  formatLineWeekday,
  getLineAccessToken,
  leaveMessage,
  makeupBookedMessage,
  makeupCancelledMessage,
  notifyLine,
  practiceBookedMessage,
  practiceCancelledMessage,
  practiceRecurringBookedMessage,
  resetLineTokenCache,
  sendLinePush,
} from "@/lib/line-notify.server";

const SLOT = {
  studentName: "小黑",
  className: "初階班",
  date: "2026-12-26",
  startTime: "15:00:00",
  endTime: "16:00:00",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("message text", () => {
  it("formats the date without the year and the weekday in Chinese", () => {
    expect(formatLineDate("2026-12-26")).toBe("12/26（六）");
    expect(formatLineDate("2026-12-27")).toBe("12/27（日）");
    expect(formatLineWeekday(6)).toBe("週六");
    expect(formatLineWeekday(0)).toBe("週日");
  });

  it("leave: confirms the leave and that it does not deduct", () => {
    expect(leaveMessage(SLOT)).toBe(
      "已收到小黑 12/26（六）15:00–16:00 初階班的請假申請，請假不扣堂。",
    );
  });

  it("makeup booked: confirms the slot and that the teacher still confirms it", () => {
    expect(makeupBookedMessage(SLOT)).toBe(
      "小黑已預約補課：12/26（六）15:00–16:00 初階班（待老師確認）。",
    );
    expect(makeupBookedMessage({ ...SLOT, location: "教室A" })).toBe(
      "小黑已預約補課：12/26（六）15:00–16:00 初階班（待老師確認）。\n地點：教室A",
    );
  });

  it("makeup cancelled: states the cancelled slot", () => {
    expect(makeupCancelledMessage(SLOT)).toBe("小黑 12/26（六）15:00–16:00 初階班的補課已取消。");
  });

  it("practice booked (one-off): confirms the slot and that practice never deducts", () => {
    expect(practiceBookedMessage(SLOT)).toBe(
      "小黑已預約練習：12/26（六）15:00–16:00 初階班。\n練習不扣堂，也不限次數。",
    );
  });

  it("practice booked (fixed weekly): confirms the weekly time", () => {
    expect(
      practiceRecurringBookedMessage({
        studentName: "小黑",
        className: "初階班",
        weekday: 6,
        startTime: "15:00:00",
        endTime: "16:00:00",
      }),
    ).toBe(
      "小黑已預約固定每週練習：每週六 15:00–16:00 初階班。\n練習不扣堂，也不限次數；取消請在網站上操作。",
    );
  });

  it("practice cancelled: one-off states the slot, recurring states the weekly time", () => {
    expect(practiceCancelledMessage({ ...SLOT, isRecurring: false })).toBe(
      "小黑 12/26（六）15:00–16:00 初階班的練習已取消。",
    );
    expect(
      practiceCancelledMessage({
        studentName: "小黑",
        className: "初階班",
        weekday: 6,
        startTime: "15:00:00",
        endTime: "16:00:00",
        isRecurring: true,
      }),
    ).toBe("小黑固定每週練習（每週六 15:00–16:00 初階班）已取消。");
  });

  it("a student without a class still reads naturally", () => {
    expect(leaveMessage({ ...SLOT, className: null })).toBe(
      "已收到小黑 12/26（六）15:00–16:00的請假申請，請假不扣堂。",
    );
  });
});

describe("token issuance and caching", () => {
  const fetchMock = vi.fn();
  const TOKEN_BODY = { access_token: "tok-1", expires_in: 2592000, token_type: "Bearer" };

  beforeEach(() => {
    resetLineTokenCache();
    fetchMock.mockReset();
    process.env["LINE_CHANNEL_ID"] = "2011111111";
    process.env["LINE_CHANNEL_SECRET"] = "secret";
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env["LINE_CHANNEL_ID"];
    delete process.env["LINE_CHANNEL_SECRET"];
  });

  it("issues a token with the client-credentials flow and reuses it while valid", async () => {
    fetchMock.mockResolvedValue(jsonResponse(TOKEN_BODY));
    vi.stubGlobal("fetch", fetchMock);

    expect(await getLineAccessToken({ nowMs: 1_000 })).toBe("tok-1");
    expect(await getLineAccessToken({ nowMs: 2_000 })).toBe("tok-1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.line.me/oauth2/v2.1/token");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ "Content-Type": "application/x-www-form-urlencoded" });
    const body = new URLSearchParams(init.body as string);
    expect(body.get("grant_type")).toBe("client_credentials");
    expect(body.get("client_id")).toBe("2011111111");
    expect(body.get("client_secret")).toBe("secret");
  });

  it("fetches a fresh token once the cached one is near expiry", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(TOKEN_BODY))
      .mockResolvedValueOnce(jsonResponse({ ...TOKEN_BODY, access_token: "tok-2" }));
    vi.stubGlobal("fetch", fetchMock);

    expect(await getLineAccessToken({ nowMs: 1_000 })).toBe("tok-1");
    // expires_in is 30 days; one second before the safety margin ends, refresh.
    const expiresAt = 1_000 + 2_592_000 * 1000;
    expect(await getLineAccessToken({ nowMs: expiresAt - 61_000 })).toBe("tok-1");
    expect(await getLineAccessToken({ nowMs: expiresAt - 59_000 })).toBe("tok-2");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("a failed token request returns null and does not poison the cache", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ error: "nope" }, 500))
      .mockResolvedValueOnce(jsonResponse(TOKEN_BODY));
    vi.stubGlobal("fetch", fetchMock);

    expect(await getLineAccessToken({ nowMs: 1_000 })).toBeNull();
    expect(await getLineAccessToken({ nowMs: 2_000 })).toBe("tok-1");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("skips silently when the credentials are not configured", async () => {
    delete process.env["LINE_CHANNEL_ID"];
    delete process.env["LINE_CHANNEL_SECRET"];
    fetchMock.mockResolvedValue(jsonResponse(TOKEN_BODY));
    vi.stubGlobal("fetch", fetchMock);

    expect(await getLineAccessToken()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("push", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    resetLineTokenCache();
    fetchMock.mockReset();
    process.env["LINE_CHANNEL_ID"] = "2011111111";
    process.env["LINE_CHANNEL_SECRET"] = "secret";
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env["LINE_CHANNEL_ID"];
    delete process.env["LINE_CHANNEL_SECRET"];
  });

  it("pushes with a Bearer token and the expected body", async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url === "https://api.line.me/oauth2/v2.1/token") {
        return Promise.resolve(
          jsonResponse({ access_token: "tok-1", expires_in: 2592000, token_type: "Bearer" }),
        );
      }
      return Promise.resolve(jsonResponse({}));
    });

    expect(await sendLinePush("U123", "hello")).toBe(true);
    const pushCall = fetchMock.mock.calls.find(
      ([url]) => url === "https://api.line.me/v2/bot/message/push",
    );
    expect(pushCall).toBeDefined();
    const [, init] = pushCall as [string, RequestInit];
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({
      "Content-Type": "application/json",
      Authorization: "Bearer tok-1",
    });
    expect(JSON.parse(init.body as string)).toEqual({
      to: "U123",
      messages: [{ type: "text", text: "hello" }],
    });
  });

  it("a failed push resolves false instead of throwing", async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url === "https://api.line.me/oauth2/v2.1/token") {
        return Promise.resolve(
          jsonResponse({ access_token: "tok-1", expires_in: 2592000, token_type: "Bearer" }),
        );
      }
      return Promise.reject(new Error("network down"));
    });

    await expect(sendLinePush("U123", "hello")).resolves.toBe(false);
  });

  it("notifyLine skips a parent with no bound LINE account without calling LINE", async () => {
    expect(await notifyLine(null, "hello")).toBe(false);
    expect(await notifyLine(undefined, "hello")).toBe(false);
    expect(await notifyLine("", "hello")).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("notifyLine never throws when LINE is unreachable", async () => {
    fetchMock.mockRejectedValue(new Error("network down"));
    await expect(notifyLine("U123", "hello")).resolves.toBe(false);
  });

  it("notifyLine skips silently when the credentials are not configured", async () => {
    delete process.env["LINE_CHANNEL_ID"];
    delete process.env["LINE_CHANNEL_SECRET"];
    expect(await notifyLine("U123", "hello")).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
