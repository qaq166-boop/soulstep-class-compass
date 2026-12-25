import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { ParentShell } from "@/components/parent-shell";
import { EmptyState, ErrorState, LoadingRows } from "@/components/states";
import { Pill } from "@/components/status-badge";
import { usePeriodCounts } from "@/hooks/use-period-counts";
import { formatSlotDate, hm } from "@/lib/format";
import { buildParentRecord, RECORD_KIND_LABEL, type ParentRecordKind } from "@/lib/parent-record";
import { bookingsQuery, sessionsAllQuery, studentQuery } from "@/lib/queries";
import {
  currentMonthInTaipei,
  formatPeriodRange,
  periodBoundsForMonth,
  PLAN_CLASSES,
  PLAN_LABEL,
  type BillingPlan,
} from "@/lib/class-calendar";

export const Route = createFileRoute("/_authenticated/children/$studentId")({
  head: () => ({
    meta: [{ title: "課堂紀錄｜靈魂所在家長補課管理" }, { name: "robots", content: "noindex" }],
  }),
  component: ChildPage,
});

const KIND_TONE: Record<ParentRecordKind, "success" | "brand" | "warning"> = {
  class: "success",
  makeup: "brand",
  leave: "warning",
};

/**
 * The plan line and remaining/used boxes, counted from this month's billing period so they
 * match the home card. The global ledger balance is not shown here: it can be higher than
 * this period's classes (manual top-ups), which used to make this page disagree with home.
 * While the period's sessions load a dash is shown; a failed load falls back to the stored
 * global counters.
 */
function ChildPeriodSummary({
  student,
}: {
  student: { id: string; plan: BillingPlan; balance: number; used_classes: number };
}) {
  const month = currentMonthInTaipei();
  const bounds = periodBoundsForMonth(student.plan, month);
  const { counts, isError } = usePeriodCounts(
    student.id,
    student.plan,
    bounds,
    true,
    student.balance,
  );
  const remaining = isError ? student.balance : (counts?.remaining ?? null);
  const used = isError ? student.used_classes : (counts?.used ?? null);
  const period = student.plan === "quarterly" ? "本季" : "本期";
  return (
    <>
      <p className="mt-1 text-sm">
        {PLAN_LABEL[student.plan]}・方案 {PLAN_CLASSES[student.plan]} 堂・已排{" "}
        {counts?.scheduled ?? "–"} 堂
        <span className="text-muted-foreground">
          ・{period} {formatPeriodRange(bounds.start, bounds.end)}
        </span>
      </p>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-brand-soft px-4 py-3 text-brand-ink">
          <p className="text-sm">剩餘堂數</p>
          <p className="font-display text-4xl font-semibold">{remaining ?? "–"}</p>
        </div>
        <div className="rounded-xl bg-muted px-4 py-3">
          <p className="text-sm text-muted-foreground">已使用堂數</p>
          <p className="font-display text-4xl font-semibold">{used ?? "–"}</p>
        </div>
      </div>
    </>
  );
}

function ChildPage() {
  const { studentId } = Route.useParams();
  const student = useQuery(studentQuery(studentId));
  const sessions = useQuery(sessionsAllQuery(studentId));
  const bookings = useQuery(bookingsQuery({ studentId }));
  const record = buildParentRecord(sessions.data ?? [], bookings.data ?? []);

  return (
    <ParentShell>
      <Link
        to="/home"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden />
        返回
      </Link>
      <div className="mt-3">
        {student.isPending || sessions.isPending || bookings.isPending ? (
          <LoadingRows rows={4} />
        ) : student.isError || sessions.isError || bookings.isError ? (
          <ErrorState
            onRetry={() => {
              void student.refetch();
              void sessions.refetch();
              void bookings.refetch();
            }}
          />
        ) : !student.data ? (
          <EmptyState
            title="找不到這位孩子的資料"
            hint="可能尚未綁定到您的帳號，請聯絡教室老師。"
          />
        ) : (
          <div className="space-y-8">
            <div>
              <h1 className="font-display text-2xl font-semibold">{student.data.name}</h1>
              <p className="text-sm text-muted-foreground">
                {student.data.class_name ?? "尚未設定班級"}
              </p>
              <ChildPeriodSummary student={student.data} />
            </div>

            <section className="space-y-3">
              <h2 className="font-display text-xl font-semibold">課堂紀錄</h2>
              {record.length === 0 ? (
                <EmptyState title="尚無課堂紀錄" hint="孩子上課、補課或請假後，紀錄會列在這裡。" />
              ) : (
                <ul className="divide-y divide-border rounded-xl border border-border bg-card">
                  {record.map((entry, index) => (
                    <li
                      key={`${entry.kind}-${entry.date}-${entry.startTime}-${index}`}
                      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3"
                    >
                      <div className="min-w-0">
                        <p className="font-medium">
                          {formatSlotDate(entry.date)} {hm(entry.startTime)}–{hm(entry.endTime)}
                        </p>
                        {entry.location ? (
                          <p className="truncate text-sm text-muted-foreground">{entry.location}</p>
                        ) : null}
                        {entry.madeUp ? (
                          <p className="text-xs text-muted-foreground">已補課</p>
                        ) : null}
                      </div>
                      <Pill tone={KIND_TONE[entry.kind]}>{RECORD_KIND_LABEL[entry.kind]}</Pill>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </div>
    </ParentShell>
  );
}
