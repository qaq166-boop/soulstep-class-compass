import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { ParentShell } from "@/components/parent-shell";
import { EmptyState, ErrorState, LoadingRows } from "@/components/states";
import { Pill } from "@/components/status-badge";
import { formatSlotDate, hm } from "@/lib/format";
import { buildParentRecord, RECORD_KIND_LABEL, type ParentRecordKind } from "@/lib/parent-record";
import { bookingsQuery, sessionsAllQuery, studentQuery } from "@/lib/queries";
import { PLAN_SUMMARY, periodEnd } from "@/lib/class-calendar";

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
              <p className="mt-1 text-sm">
                {PLAN_SUMMARY[student.data.plan]}
                <span className="text-muted-foreground">
                  ・本期到 {formatSlotDate(periodEnd(student.data.plan))}
                </span>
              </p>
              <div className="mt-4 grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-brand-soft px-4 py-3 text-brand-ink">
                  <p className="text-sm">剩餘堂數</p>
                  <p className="font-display text-4xl font-semibold">{student.data.balance}</p>
                </div>
                <div className="rounded-xl bg-muted px-4 py-3">
                  <p className="text-sm text-muted-foreground">已使用堂數</p>
                  <p className="font-display text-4xl font-semibold">{student.data.used_classes}</p>
                </div>
              </div>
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
