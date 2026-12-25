import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { ChangePasswordCard } from "@/components/change-password-card";
import { ClassCalendar } from "@/components/class-calendar";
import { LineLinkCard } from "@/components/line-link-card";
import { NoteDialog, type NoteDialogConfig } from "@/components/note-dialog";
import { ParentHomeView } from "@/components/parent-home-view";
import { ParentShell } from "@/components/parent-shell";
import { EmptyState, ErrorState, LoadingRows } from "@/components/states";
import { useAction } from "@/hooks/use-action";
import { displayPhone, formatSlot } from "@/lib/format";
import { cancelBooking } from "@/lib/parent.functions";
import { bookingsQuery, studentsQuery } from "@/lib/queries";
import { currentMonthInTaipei } from "@/lib/class-calendar";

export const Route = createFileRoute("/_authenticated/home")({
  head: () => ({
    meta: [{ title: "我的課堂｜靈魂所在家長補課管理" }, { name: "robots", content: "noindex" }],
  }),
  component: HomePage,
});

function HomePage() {
  const { user } = Route.useRouteContext();
  const students = useQuery(studentsQuery());
  const bookings = useQuery(bookingsQuery());
  // The viewed calendar month is owned here so the counters above the calendar follow the same month.
  const [month, setMonth] = useState(currentMonthInTaipei);
  const [dialog, setDialog] = useState<NoteDialogConfig | null>(null);
  const cancel = useAction(cancelBooking, "已取消預約", () => setDialog(null));

  return (
    <ParentShell>
      {students.isPending || bookings.isPending ? (
        <LoadingRows rows={3} />
      ) : students.isError || bookings.isError ? (
        <ErrorState
          onRetry={() => {
            void students.refetch();
            void bookings.refetch();
          }}
        />
      ) : students.data.length === 0 ? (
        <EmptyState
          title="這個帳號尚未綁定學生"
          hint={
            user.phone
              ? `請聯絡教室老師，請老師將手機號碼 ${displayPhone(user.phone)} 綁定到學生資料。綁定後重新整理即可看到。`
              : "家長／學員請以手機號碼登入。若您是老師，請前往管理後台。"
          }
          action={
            user.phone ? undefined : (
              <Button asChild variant="outline">
                <Link to="/admin">前往管理後台</Link>
              </Button>
            )
          }
        />
      ) : (
        <>
          <LineLinkCard />
          <ParentHomeView
            students={students.data}
            bookings={bookings.data}
            month={month}
            calendar={
              <ClassCalendar
                students={students.data.filter((student) => student.is_active)}
                bookings={bookings.data}
                month={month}
                onMonthChange={setMonth}
              />
            }
            onCancel={(booking) =>
              setDialog({
                title: "取消這筆預約？",
                description: `${booking.student?.name ?? ""}　${booking.slot ? formatSlot(booking.slot) : ""}。取消後名額會釋出，如需補課請重新申請。`,
                confirmLabel: "確認取消",
                destructive: true,
                hideNote: true,
                onConfirm: () => cancel.mutate({ bookingId: booking.id }),
              })
            }
          />
        </>
      )}
      <ChangePasswordCard />
      <NoteDialog config={dialog} pending={cancel.isPending} onClose={() => setDialog(null)} />
    </ParentShell>
  );
}
