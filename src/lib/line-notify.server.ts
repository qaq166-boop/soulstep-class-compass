/**
 * LINE Official Account push notifications (server-only).
 *
 * The channel access token is NOT a long-lived token from the LINE Developers
 * Console: the user cannot reach the console (the provider is not visible under
 * his logins). Instead the token is issued on demand with the Channel ID +
 * Channel Secret through the OAuth client-credentials flow, then cached in
 * memory until shortly before it expires (the production rotation pattern).
 * The server re-issues a fresh token whenever the cached one is gone, so the
 * 30-day lifetime of a short-lived token never blocks a notification.
 *
 * Credentials come from the environment (LINE_CHANNEL_ID, LINE_CHANNEL_SECRET).
 * When either is missing, sending is skipped and the caller's action still
 * succeeds. Nothing here ever throws: every failure is logged and reported as
 * "not sent", so a notification can never break a leave, booking or cancel.
 */

const TOKEN_URL = "https://api.line.me/oauth2/v2.1/token";
const PUSH_URL = "https://api.line.me/v2/bot/message/push";

/** Refresh the cached token this far before it actually expires. */
const TOKEN_SAFETY_MARGIN_MS = 60_000;
/** Never let a hung LINE API hold up a parent's action longer than this. */
const LINE_TIMEOUT_MS = 10_000;

type CachedToken = { token: string; expiresAtMs: number };
let cachedToken: CachedToken | null = null;

/** Clears the in-memory token cache. Only used by tests. */
export function resetLineTokenCache(): void {
  cachedToken = null;
}

function readLineCredentials(env: NodeJS.ProcessEnv): { id: string; secret: string } | null {
  const id = env["LINE_CHANNEL_ID"];
  const secret = env["LINE_CHANNEL_SECRET"];
  if (!id || !secret) return null;
  return { id, secret };
}

type TokenResponse = { access_token?: unknown; expires_in?: unknown };

/**
 * Returns a usable channel access token, or null when LINE is not configured
 * or the token could not be issued. A cached token is reused while it is
 * still valid; a fresh one is fetched only when needed.
 */
export async function getLineAccessToken(opts: { nowMs?: number } = {}): Promise<string | null> {
  const nowMs = opts.nowMs ?? Date.now();
  if (cachedToken && nowMs < cachedToken.expiresAtMs - TOKEN_SAFETY_MARGIN_MS) {
    return cachedToken.token;
  }
  const credentials = readLineCredentials(process.env);
  if (!credentials) {
    console.warn("[line] LINE_CHANNEL_ID / LINE_CHANNEL_SECRET are not set; skipping push");
    return null;
  }
  try {
    const response = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: credentials.id,
        client_secret: credentials.secret,
      }),
      signal: AbortSignal.timeout(LINE_TIMEOUT_MS),
    });
    if (!response.ok) {
      console.error("[line] token request failed", response.status);
      return null;
    }
    const data = (await response.json()) as TokenResponse;
    if (typeof data.access_token !== "string" || typeof data.expires_in !== "number") {
      console.error("[line] token response was missing access_token or expires_in");
      return null;
    }
    cachedToken = {
      token: data.access_token,
      expiresAtMs: nowMs + data.expires_in * 1000,
    };
    return cachedToken.token;
  } catch (error) {
    // The secret and the token are never logged.
    console.error("[line] token request failed", error instanceof Error ? error.message : error);
    return null;
  }
}

/**
 * Sends one text push message to a LINE user. Returns true when LINE accepted
 * it, false otherwise (including when LINE is not configured). Never throws.
 */
export async function sendLinePush(
  lineUserId: string,
  text: string,
  opts: { nowMs?: number } = {},
): Promise<boolean> {
  const token = await getLineAccessToken(opts);
  if (!token) return false;
  try {
    const response = await fetch(PUSH_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        to: lineUserId,
        messages: [{ type: "text", text }],
      }),
      signal: AbortSignal.timeout(LINE_TIMEOUT_MS),
    });
    if (!response.ok) {
      console.error("[line] push failed", response.status);
      return false;
    }
    return true;
  } catch (error) {
    console.error("[line] push failed", error instanceof Error ? error.message : error);
    return false;
  }
}

/**
 * Best-effort entry point used after a parent action. A parent with no bound
 * LINE account is skipped silently (they simply have not bound one yet).
 * Never throws.
 */
export async function notifyLine(
  lineUserId: string | null | undefined,
  text: string,
  opts: { nowMs?: number } = {},
): Promise<boolean> {
  if (!lineUserId) return false;
  return sendLinePush(lineUserId, text, opts);
}

// ---------------------------------------------------------------------------
// Message text (Traditional Chinese). Each message is short: one confirmation
// line, plus a second line only where it tells the parent something they
// need to know (practice never deducts, a makeup booking waits for the
// teacher). Dates are written without the year: "12/27（六） 15:00–16:00".
// ---------------------------------------------------------------------------

const WEEKDAY_NAMES = ["日", "一", "二", "三", "四", "五", "六"] as const;

export function formatLineWeekday(weekday: number): string {
  return `週${WEEKDAY_NAMES[weekday] ?? "?"}`;
}

/** "2026-12-27" -> "12/27（六）". */
export function formatLineDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  if (!y || !m || !d) return date;
  const weekday = WEEKDAY_NAMES[new Date(y, m - 1, d).getDay()] ?? "";
  return `${m}/${d}（${weekday}）`;
}

const hm = (time: string) => time.slice(0, 5);

export type LineSlotDetails = {
  studentName: string;
  className: string | null;
  date: string;
  startTime: string;
  endTime: string;
  location?: string | null;
};

function classPart(className: string | null): string {
  return className ? ` ${className}` : "";
}

function timeRange(details: LineSlotDetails): string {
  return `${formatLineDate(details.date)}${hm(details.startTime)}–${hm(details.endTime)}${classPart(details.className)}`;
}

function withLocation(text: string, location?: string | null): string {
  return location ? `${text}\n地點：${location}` : text;
}

/** 1. Leave submitted. Leave never deducts a class. */
export function leaveMessage(details: LineSlotDetails): string {
  return `已收到${details.studentName} ${timeRange(details)}的請假申請，請假不扣堂。`;
}

/** 2. Makeup booked. The booking waits for the teacher to confirm it. */
export function makeupBookedMessage(details: LineSlotDetails): string {
  return withLocation(
    `${details.studentName}已預約補課：${timeRange(details)}（待老師確認）。`,
    details.location,
  );
}

/** 4. Makeup cancelled. */
export function makeupCancelledMessage(details: LineSlotDetails): string {
  return `${details.studentName} ${timeRange(details)}的補課已取消。`;
}

/** 3. Practice booked (one-off). Practice never deducts and has no limit. */
export function practiceBookedMessage(details: LineSlotDetails): string {
  return withLocation(
    `${details.studentName}已預約練習：${timeRange(details)}。\n練習不扣堂，也不限次數。`,
    details.location,
  );
}

export type LineWeeklyDetails = {
  studentName: string;
  className: string | null;
  weekday: number;
  startTime: string;
  endTime: string;
  location?: string | null;
};

function weeklyRange(details: LineWeeklyDetails): string {
  return `每${formatLineWeekday(details.weekday)} ${hm(details.startTime)}–${hm(details.endTime)}${classPart(details.className)}`;
}

/** 3. Practice booked (fixed weekly slot, repeats until cancelled). */
export function practiceRecurringBookedMessage(details: LineWeeklyDetails): string {
  return withLocation(
    `${details.studentName}已預約固定每週練習：${weeklyRange(details)}。\n練習不扣堂，也不限次數；取消請在網站上操作。`,
    details.location,
  );
}

/** 5. Practice cancelled (one-off or fixed weekly). */
export function practiceCancelledMessage(
  details: (LineSlotDetails & { isRecurring: false }) | (LineWeeklyDetails & { isRecurring: true }),
): string {
  if (details.isRecurring) {
    return `${details.studentName}固定每週練習（${weeklyRange(details)}）已取消。`;
  }
  return `${details.studentName} ${timeRange(details)}的練習已取消。`;
}
