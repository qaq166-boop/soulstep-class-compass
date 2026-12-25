import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/admin-shell";
import { DateTextInput } from "@/components/date-field";
import { SessionTable } from "@/components/class-sessions-admin";
import { EmptyState, ErrorState, LoadingRows } from "@/components/states";
import { formatSlotDate, isValidDateString, todayInTaipei } from "@/lib/format";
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
  // Typed as text: the native date input splits the date into segments, so typing
  // a full date can land in the wrong segment. Navigate only once the draft is a
  // complete, real date; an invalid draft reverts when the field loses focus.
  const [draft, setDraft] = useState(date);
  useEffect(() => {
    setDraft(date);
  }, [date]);
  const draftValid = draft === "" || isValidDateString(draft);
  // Attendance is only possible on the class day itself: the database rejects
  // future dates ("還沒到上課日，無法點名"), and the table hides the buttons for
  // them. Say so, or the teacher reads the missing buttons as a bug.
  const isFuture = date > todayInTaipei();

  return (
    <>
      <PageHeader
        title="課表點名"
        description="對當天的課登記到課或未到。到課扣 1 堂；未到與請假不扣堂。"
      />
      <div className="mb-4 max-w-52">
        <Label htmlFor="classes-date">上課日期</Label>
        <DateTextInput
          id="classes-date"
          className="mt-1.5"
          value={draft}
          onChange={(e) => {
            const value = e.target.value;
            setDraft(value);
            if (isValidDateString(value)) void navigate({ to: ".", search: { date: value } });
          }}
          onBlur={() => {
            if (!isValidDateString(draft)) setDraft(date);
          }}
        />
        {!draftValid ? (
          <p className="mt-1 text-xs text-destructive">
            日期格式請用 YYYY-MM-DD（例如 2027-01-15）。
          </p>
        ) : null}
        {isFuture ? (
          <p className="mt-1 text-xs text-muted-foreground">
            未來日期的課堂要等到當天才能點名，現在只能調整時間或取消。
          </p>
        ) : null}
      </div>
      {sessions.isPending ? (
        <LoadingRows rows={3} />
      ) : sessions.isError ? (
        <ErrorState onRetry={() => void sessions.refetch()} />
      ) : sessions.data.length === 0 ? (
        <EmptyState
          title={`${formatSlotDate(date)} 沒有排定的課`}
          hint="如果這天應該有課，請到學生頁確認固定上課時間，並按「產生本期課表」建立課表；如果這天本來就沒有課，就不用處理。"
        />
      ) : (
        <SessionTable sessions={sessions.data} />
      )}
    </>
  );
}
