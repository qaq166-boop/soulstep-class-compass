import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/admin-shell";
import { SessionTable } from "@/components/class-sessions-admin";
import { EmptyState, ErrorState, LoadingRows } from "@/components/states";
import { formatSlotDate, todayInTaipei } from "@/lib/format";
import { sessionsByDateQuery } from "@/lib/queries";

export const Route = createFileRoute("/_authenticated/admin/classes")({
  validateSearch: (search: Record<string, unknown>): { date?: string } => {
    const value = search["date"];
    return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? { date: value } : {};
  },
  component: ClassesPage,
});

function ClassesPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const date = search.date ?? todayInTaipei();
  const sessions = useQuery(sessionsByDateQuery(date));

  return (
    <>
      <PageHeader title="課表點名" description="對當天的課登記到課或未到。到課扣 1 堂；未到與請假不扣堂。" />
      <div className="mb-4 max-w-52">
        <Label htmlFor="classes-date">上課日期</Label>
        <Input
          id="classes-date"
          className="mt-1.5"
          type="date"
          value={date}
          onChange={(e) => {
            const value = e.target.value;
            void navigate({ to: ".", search: value ? { date: value } : {} });
          }}
        />
      </div>
      {sessions.isPending ? (
        <LoadingRows rows={3} />
      ) : sessions.isError ? (
        <ErrorState onRetry={() => void sessions.refetch()} />
      ) : sessions.data.length === 0 ? (
        <EmptyState title={`${formatSlotDate(date)} 沒有排定的課`} hint="請先到學生頁設定固定上課時間並產生課表。" />
      ) : (
        <SessionTable sessions={sessions.data} />
      )}
    </>
  );
}
