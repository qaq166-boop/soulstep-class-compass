import { useQuery } from "@tanstack/react-query";
import {
  capCountsByBalance,
  periodClassCounts,
  type BillingPlan,
  type PeriodClassCounts,
} from "@/lib/class-calendar";
import { sessionsRangeQuery } from "@/lib/queries";

/**
 * A student's remaining/used classes for one billing period, counted from the period's sessions so the
 * numbers match the calendar checkmarks. Monthly counts the single 29th–28th period; quarterly counts the
 * whole quarter. The remaining is capped by the global balance when passed: deductions draw from that
 * ledger, so the display never shows more remaining than attendance can deduct. Returns null counts
 * while the sessions load; on error the caller falls back to the stored global counters. Manual top-ups
 * do not add to the period's remaining — they only raise the cap.
 */
export function usePeriodCounts(
  studentId: string,
  plan: BillingPlan,
  bounds: { start: string; end: string },
  enabled = true,
  balance?: number,
) {
  const sessions = useQuery({
    ...sessionsRangeQuery(studentId, bounds.start, bounds.end),
    enabled,
  });
  const counts: PeriodClassCounts | null = sessions.data
    ? periodClassCounts(plan, sessions.data, bounds)
    : null;
  const capped = counts && balance !== undefined ? capCountsByBalance(counts, balance) : counts;
  return { counts: capped, isPending: sessions.isPending, isError: sessions.isError };
}
