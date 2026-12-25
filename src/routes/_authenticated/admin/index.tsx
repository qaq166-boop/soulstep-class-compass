import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/admin-shell";
import { EmptyState, ErrorState, LoadingRows } from "@/components/states";
import { SlotStatusBadge } from "@/components/status-badge";
import { formatDateTime, formatSlot, slotDisplayStatus } from "@/lib/format";
import { bookingsQuery, dashboardQuery } from "@/lib/queries";

export const Route = createFileRoute("/_authenticated/admin/")({
  component: DashboardPage,
});

function Stat({ label, value, hint }: { label: string; value: number; hint: string }) {
  return (
    <div className="rounded-2xl border border-border bg-card px-5 py-4 shadow-soft">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-1 font-display text-4xl font-semibold">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

function DashboardPage() {
  const dashboard = useQuery(dashboardQuery());
  const pending = useQuery(bookingsQuery({ status: "pending" }));

  if (dashboard.isPending || pending.isPending) return <LoadingRows rows={4} />;
  if (dashboard.isError || pending.isError) {
    return (
      <ErrorState
        onRetry={() => {
          void dashboard.refetch();
          void pending.refetch();
        }}
      />
    );
  }

  const { activeStudents, pendingBookings, upcomingSlots } = dashboard.data;

  return (
    <>
      <PageHeader title="總覽" description="學生人數、待處理的補課申請與近期補課時段。" />
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="啟用中學生" value={activeStudents} hint="不含已停用的學生" />
        <Stat label="待審核申請" value={pendingBookings} hint="家長／學員已送出、等待老師處理" />
        <Stat label="近期補課時段" value={upcomingSlots.length} hint="今天起最近的時段（最多顯示 6 筆）" />
      </div>

      <div className="mt-8 grid gap-8 lg:grid-cols-2">
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-xl font-semibold">待審核申請</h2>
            <Button asChild variant="outline" size="sm">
              <Link to="/admin/bookings">前往審核</Link>
            </Button>
          </div>
          {pending.data.length === 0 ? (
            <EmptyState title="沒有待審核的申請" hint="家長／學員送出補課申請後會出現在這裡。" />
          ) : (
            <ul className="divide-y divide-border rounded-xl border border-border bg-card">
              {pending.data.slice(0, 6).map((booking) => (
                <li key={booking.id} className="px-4 py-3">
                  <p className="font-medium">{booking.student?.name ?? "學生"}</p>
                  <p className="text-sm text-muted-foreground">{booking.slot ? formatSlot(booking.slot) : "—"}</p>
                  <p className="text-xs text-muted-foreground">申請時間 {formatDateTime(booking.created_at)}</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-xl font-semibold">近期補課</h2>
            <Button asChild variant="outline" size="sm">
              <Link to="/admin/slots">管理時段</Link>
            </Button>
          </div>
          {upcomingSlots.length === 0 ? (
            <EmptyState title="尚未建立補課時段" hint="建立時段後，家長／學員才能送出補課申請。" />
          ) : (
            <ul className="divide-y divide-border rounded-xl border border-border bg-card">
              {upcomingSlots.map((slot) => (
                <li key={slot.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="font-medium">{formatSlot(slot)}</p>
                    <p className="truncate text-sm text-muted-foreground">
                      {slot.location ?? "未填地點"}・已預約 {slot.booked_count}／{slot.capacity}
                    </p>
                  </div>
                  <SlotStatusBadge status={slotDisplayStatus(slot)} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
