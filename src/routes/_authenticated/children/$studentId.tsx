import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { ParentShell } from "@/components/parent-shell";
import { EmptyState, ErrorState, LoadingRows } from "@/components/states";
import { BookingStatusBadge } from "@/components/status-badge";
import { formatDateTime, formatSlot, signed, TXN_TYPE_LABEL } from "@/lib/format";
import { bookingsQuery, studentQuery, transactionsQuery } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { PLAN_SUMMARY, periodEnd } from "@/lib/class-calendar";
import { formatSlotDate as formatPlanDate } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/children/$studentId")({
  head: () => ({ meta: [{ title: "課堂紀錄｜靈魂所在家長補課管理" }, { name: "robots", content: "noindex" }] }),
  component: ChildPage,
});

function ChildPage() {
  const { studentId } = Route.useParams();
  const student = useQuery(studentQuery(studentId));
  const transactions = useQuery(transactionsQuery(studentId));
  const bookings = useQuery(bookingsQuery({ studentId }));

  return (
    <ParentShell>
      <Link to="/home" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden />
        返回
      </Link>
      <div className="mt-3">
        {student.isPending || transactions.isPending || bookings.isPending ? (
          <LoadingRows rows={4} />
        ) : student.isError || transactions.isError || bookings.isError ? (
          <ErrorState
            onRetry={() => {
              void student.refetch();
              void transactions.refetch();
              void bookings.refetch();
            }}
          />
        ) : !student.data ? (
          <EmptyState title="找不到這位孩子的資料" hint="可能尚未綁定到您的帳號，請聯絡教室老師。" />
        ) : (
          <div className="space-y-8">
            <div>
              <h1 className="font-display text-2xl font-semibold">{student.data.name}</h1>
              <p className="text-sm text-muted-foreground">{student.data.class_name ?? "尚未設定班級"}</p>
              <p className="mt-1 text-sm">
                {PLAN_SUMMARY[student.data.plan]}
                <span className="text-muted-foreground">・本期到 {formatPlanDate(periodEnd(student.data.plan))}</span>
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
              <h2 className="font-display text-xl font-semibold">堂數紀錄</h2>
              {transactions.data.length === 0 ? (
                <EmptyState title="尚無堂數紀錄" hint="老師登記堂數後，每一筆增加與扣除都會列在這裡。" />
              ) : (
                <ul className="divide-y divide-border rounded-xl border border-border bg-card">
                  {transactions.data.map((txn) => (
                    <li key={txn.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3">
                      <div className="min-w-0">
                        <p className="font-medium">{TXN_TYPE_LABEL[txn.type]}</p>
                        <p className="text-xs text-muted-foreground">{formatDateTime(txn.created_at)}</p>
                        {txn.note ? <p className="mt-0.5 text-sm text-muted-foreground">{txn.note}</p> : null}
                      </div>
                      <div className="text-right">
                        <p
                          className={cn(
                            "font-display text-xl font-semibold",
                            txn.amount > 0 ? "text-success-ink" : txn.amount < 0 ? "text-danger-ink" : "text-muted-foreground",
                          )}
                        >
                          {txn.amount === 0 ? "不扣堂" : signed(txn.amount)}
                        </p>
                        <p className="text-xs text-muted-foreground">剩餘 {txn.balance_after} 堂</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="space-y-3">
              <h2 className="font-display text-xl font-semibold">補課紀錄</h2>
              {bookings.data.length === 0 ? (
                <EmptyState title="尚無補課紀錄" />
              ) : (
                <ul className="divide-y divide-border rounded-xl border border-border bg-card">
                  {bookings.data.map((booking) => (
                    <li key={booking.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3">
                      <div className="min-w-0">
                        <p className="font-medium">{booking.slot ? formatSlot(booking.slot) : "時段資料已不存在"}</p>
                        {booking.slot?.location ? <p className="truncate text-sm text-muted-foreground">{booking.slot.location}</p> : null}
                        {booking.attendance ? (
                          <p className="text-xs text-muted-foreground">出席：{booking.attendance.status === "attended" ? "到課" : "未到"}</p>
                        ) : null}
                      </div>
                      <BookingStatusBadge status={booking.status} />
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
