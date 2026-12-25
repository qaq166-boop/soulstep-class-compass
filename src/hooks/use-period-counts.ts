import { useQuery } from "@tanstack/react-query";
import { periodClassCounts, type BillingPlan, type PeriodClassCounts } from "@/lib/class-calendar";
import { sessionsRangeQuery } from "@/lib/queries";

/**
 * A student's remaining/used classes for one billing period, counted from the period's sessions so the
 * numbers match the calendar checkmarks. Monthly counts the single 29th–28th period; quarterly counts the
 * whole quarter. Returns null counts while the sessions load; on error the caller falls back to the
 * stored global counters. Manual top-ups are not reflected here: they adjust the global balance, not the
 * period's sessions.
 */
export function usePeriodCounts(
  studentId: string,
  plan: BillingPlan,
  bounds: { start: string; end: string },
  enabled = true,
) {
  const sessions = useQuery({
    ...sessionsRangeQuery(studentId, bounds.start, bounds.end),
    enabled,
  });
  const counts: PeriodClassCounts | null = sessions.data
    ? periodClassCounts(plan, sessions.data, bounds)
    : null;
  return { counts, isPending: sessions.isPending, isError: sessions.isError };
}
