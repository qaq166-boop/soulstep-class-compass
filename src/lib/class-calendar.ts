import type { Database } from "@/integrations/supabase/types";

export type SessionStatus = Database["public"]["Enums"]["class_session_status"];
type BookingStatus = Database["public"]["Enums"]["booking_status"];

/** Makeup bookings on a student's calendar, keyed by slot date and ordered by time; cancelled and rejected ones are left out. */
export function makeupsByDate<
  T extends {
    student_id: string;
    status: BookingStatus;
    slot: { slot_date: string; start_time: string } | null;
  },
>(bookings: T[], studentId: string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const booking of bookings) {
    if (booking.student_id !== studentId || !booking.slot) continue;
    if (booking.status === "cancelled" || booking.status === "rejected") continue;
    const list = map.get(booking.slot.slot_date) ?? [];
    list.push(booking);
    map.set(booking.slot.slot_date, list);
  }
  for (const list of map.values())
    list.sort((a, b) => (a.slot?.start_time ?? "").localeCompare(b.slot?.start_time ?? ""));
  return map;
}

export type BillingPlan = Database["public"]["Enums"]["billing_plan"];

export const PLAN_LABEL: Record<BillingPlan, string> = { monthly: "月費", quarterly: "季費" };
/** Classes a plan gives each period; the database resets the balance to the same numbers. */
export const PLAN_CLASSES: Record<BillingPlan, number> = { monthly: 4, quarterly: 12 };
export const PLAN_SUMMARY: Record<BillingPlan, string> = {
  monthly: "月費・每期 4 堂",
  quarterly: "季費・每季 12 堂",
};

const isoDay = (date: Date) => date.toISOString().slice(0, 10);

function taipeiToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei" }).format(now);
}

/**
 * The billing period that contains the day; the database uses the same rule. A period ends on a 28th and
 * starts the day after the previous 28th (the 29th, or 1 March when February has no 29th), so periods never
 * overlap or leave a day out. A quarter is three periods, ending on 28 March, June, September and December.
 */
export function periodBounds(
  plan: BillingPlan,
  day: string = taipeiToday(),
): { start: string; end: string } {
  const [y = 0, m = 1, d = 1] = day.split("-").map(Number);
  let endIndex = y * 12 + (m - 1) + (d > 28 ? 1 : 0);
  if (plan === "quarterly") endIndex += (3 - (((endIndex % 12) + 1) % 3)) % 3;
  const startIndex = endIndex - (plan === "quarterly" ? 3 : 1);
  return {
    start: isoDay(new Date(Date.UTC(Math.floor(startIndex / 12), startIndex % 12, 29))),
    end: isoDay(new Date(Date.UTC(Math.floor(endIndex / 12), endIndex % 12, 28))),
  };
}

/** Last day of the plan's current period: the 28th that closes the period or the quarter. */
export function periodEnd(plan: BillingPlan, day: string = taipeiToday()): string {
  return periodBounds(plan, day).end;
}

/**
 * The billing period (or quarter) a viewed calendar month belongs to: the one that ends on the 28th of
 * that month (or the quarter-end 28th). A calendar month straddles two periods (days 1–28 in one, from
 * the 29th in the next); the counters always follow the period that ends in the viewed month, never the
 * next one. Monthly is fixed to that single period; quarterly is the whole quarter ending that month.
 */
export function periodBoundsForMonth(
  plan: BillingPlan,
  month: string,
): { start: string; end: string } {
  return periodBounds(plan, `${month}-28`);
}

/** "11/29–12/28", or with years when the range crosses New Year ("2026/12/29–2027/3/28"). */
export function formatPeriodRange(start: string, end: string): string {
  const [sy, sm, sd] = start.split("-").map(Number);
  const [ey, em, ed] = end.split("-").map(Number);
  return sy === ey ? `${sm}/${sd}–${em}/${ed}` : `${sy}/${sm}/${sd}–${ey}/${em}/${ed}`;
}

/** A class that used up one of the period's classes: attended, or made up after a leave. */
export const isConsumedSession = (status: SessionStatus) =>
  status === "attended" || status === "makeup_completed";

export type PeriodClassCounts = {
  start: string;
  end: string;
  total: number;
  used: number;
  remaining: number;
  /** Class days on the timetable this period (every session except cancelled ones): the number the student card shows as 已排. */
  scheduled: number;
};

/**
 * Remaining/used classes for one billing period, counted from the period's sessions so the numbers match
 * the checkmarks on the calendar. A session counts as used once it was attended or completed as a makeup;
 * scheduled, on-leave, absent and cancelled sessions do not use a class. `scheduled` counts every class
 * day on the timetable except cancelled ones, so the card can show the plan's classes next to how many
 * are actually scheduled (a student who joined mid-period may have fewer scheduled than the plan grants).
 * Remaining never goes below zero: extra consumed sessions (for example added by hand) show as used
 * beyond the plan's classes.
 */
export function periodClassCounts(
  plan: BillingPlan,
  sessions: { class_date: string; status: SessionStatus }[],
  bounds: { start: string; end: string },
): PeriodClassCounts {
  const total = PLAN_CLASSES[plan];
  const inBounds = sessions.filter(
    (session) => session.class_date >= bounds.start && session.class_date <= bounds.end,
  );
  const used = inBounds.filter((session) => isConsumedSession(session.status)).length;
  const scheduled = inBounds.filter((session) => session.status !== "cancelled").length;
  return { ...bounds, total, used, remaining: Math.max(0, total - used), scheduled };
}

/**
 * The remaining classes the display shows: the period's remaining classes, capped by the global
 * balance — the ledger attendance and makeup deductions actually draw from. A student whose balance
 * was never topped up (for example a new quarterly student at 0) shows 0 remaining even though the
 * plan grants 12 this quarter, so the display never promises more than attendance can deduct. Used
 * stays the period's sessions used.
 */
export function capCountsByBalance(counts: PeriodClassCounts, balance: number): PeriodClassCounts {
  return { ...counts, remaining: Math.max(0, Math.min(counts.remaining, balance)) };
}

export const WEEKDAY_NAMES = ["日", "一", "二", "三", "四", "五", "六"] as const;

export const SESSION_STATUS_LABEL: Record<SessionStatus, string> = {
  scheduled: "已排課",
  leave_requested: "已請假",
  leave_approved: "已請假",
  attended: "到課",
  absent: "未到",
  cancelled: "已取消",
  makeup_completed: "已補課",
};

export const LEAVE_REASONS = ["生病", "學校活動", "家庭因素", "其他"] as const;
/** Leave closes this long before the class starts; the database enforces the same rule. */
export const LEAVE_CUTOFF_HOURS = 2;

export const isLeave = (status: SessionStatus) =>
  status === "leave_requested" || status === "leave_approved";

/** "2026-12" for the month that is current in Taipei. */
export function currentMonthInTaipei(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei" }).format(now).slice(0, 7);
}

export function shiftMonth(month: string, delta: number): string {
  const [y = 0, m = 1] = month.split("-").map(Number);
  const index = y * 12 + (m - 1) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

export function monthBounds(month: string): { first: string; last: string } {
  const [y = 0, m = 1] = month.split("-").map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { first: `${month}-01`, last: `${month}-${String(days).padStart(2, "0")}` };
}

export function monthLabel(month: string): string {
  const [y = 0, m = 1] = month.split("-").map(Number);
  return `${y} 年 ${m} 月`;
}

/** Weeks (Sunday first) of the month; cells outside the month are null. */
export function monthGrid(month: string): (string | null)[][] {
  const [y = 0, m = 1] = month.split("-").map(Number);
  const offset = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells: (string | null)[] = Array.from({ length: offset }, () => null);
  for (let day = 1; day <= days; day++) cells.push(`${month}-${String(day).padStart(2, "0")}`);
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** The class start as an instant; class times are Taipei wall-clock times (UTC+8, no DST). */
export function classStart(session: { class_date: string; start_time: string }): Date {
  return new Date(`${session.class_date}T${session.start_time.slice(0, 8).padEnd(8, ":00")}+08:00`);
}

/** Whether leave can still be requested or withdrawn. */
export function beforeLeaveCutoff(
  session: { class_date: string; start_time: string },
  now: Date = new Date(),
): boolean {
  return classStart(session).getTime() - LEAVE_CUTOFF_HOURS * 3_600_000 > now.getTime();
}

export function scheduleLabel(schedule: { weekday: number; start_time: string }): string {
  return `每週${WEEKDAY_NAMES[schedule.weekday] ?? "?"} ${schedule.start_time.slice(0, 5)}`;
}

export type FixedScheduleLike = {
  weekday: number;
  start_time: string;
  end_time: string;
  effective_from: string;
};

/**
 * The fixed time the teacher is about to add, if an identical one already exists for the student.
 * A duplicate is the same weekday, time and effective date: the student cannot be in two places at
 * once, and a changed time is added as a new row with a later effective date instead. Location is
 * not part of the match — the same time in a different room is still the same class.
 */
export function findDuplicateSchedule<T extends FixedScheduleLike>(
  existing: T[],
  candidate: FixedScheduleLike,
): T | undefined {
  return existing.find(
    (schedule) =>
      schedule.weekday === candidate.weekday &&
      schedule.start_time === candidate.start_time &&
      schedule.end_time === candidate.end_time &&
      schedule.effective_from === candidate.effective_from,
  );
}
