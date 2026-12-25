import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { Database } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PageHeader, TableCard } from "@/components/admin-shell";
import { NoteDialog, type NoteDialogConfig } from "@/components/note-dialog";
import { EmptyState, ErrorState, LoadingRows } from "@/components/states";
import { BookingStatusBadge, Pill } from "@/components/status-badge";
import { useAction } from "@/hooks/use-action";
import {
  cancelCompletedBooking,
  completeBooking,
  recordAttendance,
  reviewBooking,
} from "@/lib/admin.functions";
import { BOOKING_STATUS_LABEL, formatSlot, formatSlotDate } from "@/lib/format";
import { refundedClasses } from "@/lib/makeup-slots";
import { bookingsQuery, settingsQuery } from "@/lib/queries";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/bookings")({
  component: BookingsPage,
});

type BookingStatus = Database["public"]["Enums"]["booking_status"];
const FILTERS: BookingStatus[] = [
  "pending",
  "approved",
  "completed",
  "no_show",
  "rejected",
  "cancelled",
];

function BookingsPage() {
  const [status, setStatus] = useState<BookingStatus>("pending");
  const bookings = useQuery(bookingsQuery({ status }));
  const settings = useQuery(settingsQuery());
  const [dialog, setDialog] = useState<NoteDialogConfig | null>(null);
  const close = () => setDialog(null);
  // After an action the list follows the booking to its new status, so the result is on screen right away.
  const [next, setNext] = useState<BookingStatus | null>(null);
  const done = () => {
    close();
    if (next) setStatus(next);
    setNext(null);
  };
  const review = useAction(reviewBooking, "已更新預約狀態", done);
  const attendance = useAction(recordAttendance, "已登記出席狀況", done);
  const complete = useAction(completeBooking, "已登記補課完成並扣除堂數", done);
  const cancelCompleted = useAction(cancelCompletedBooking, "已取消完成並還回堂數", done);
  const pending =
    review.isPending || attendance.isPending || complete.isPending || cancelCompleted.isPending;

  const completionCost = settings.data?.makeup_completion_deduction ?? 1;
  const noShowCost = settings.data?.no_show_deduction ?? 0;

  return (
    <>
      <PageHeader
        title="預約審核"
        description="審核家長／學員的補課申請，並在補課當天登記到課與完成。"
      />
      <div className="mb-4 flex gap-1 overflow-x-auto pb-1" role="tablist" aria-label="依狀態篩選">
        {FILTERS.map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={status === value}
            onClick={() => setStatus(value)}
            className={cn(
              "shrink-0 rounded-full border px-4 py-1.5 text-sm font-medium transition-colors",
              status === value
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground",
            )}
          >
            {BOOKING_STATUS_LABEL[value]}
          </button>
        ))}
      </div>

      {bookings.isPending ? (
        <LoadingRows rows={4} />
      ) : bookings.isError ? (
        <ErrorState onRetry={() => void bookings.refetch()} />
      ) : bookings.data.length === 0 ? (
        <EmptyState title={`沒有「${BOOKING_STATUS_LABEL[status]}」的預約`} />
      ) : (
        <TableCard>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>學生</TableHead>
                <TableHead>補課時段</TableHead>
                <TableHead>狀態</TableHead>
                <TableHead>備註</TableHead>
                <TableHead className="text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {bookings.data.map((booking) => {
                const who = `${booking.student?.name ?? "學生"} ${booking.slot ? formatSlot(booking.slot) : ""}`;
                // What cancelling the completion actually refunds: the classes deducted when
                // this makeup was completed. The current rule may have changed since then.
                const refunded = refundedClasses(booking.transactions, completionCost);
                return (
                  <TableRow key={booking.id}>
                    <TableCell className="whitespace-nowrap">
                      <p className="font-medium">{booking.student?.name ?? "—"}</p>
                      <p className="text-xs text-muted-foreground">
                        {booking.student?.class_name ?? ""}
                      </p>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <p>{booking.slot ? formatSlot(booking.slot) : "—"}</p>
                      <p className="text-xs text-muted-foreground">
                        {booking.slot?.location ?? ""}
                      </p>
                      {booking.makeup_for ? (
                        <p className="text-xs text-muted-foreground">
                          補 {formatSlotDate(booking.makeup_for.class_date)} 請假的課
                        </p>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col items-start gap-1">
                        <BookingStatusBadge status={booking.status} />
                        {booking.status === "approved" &&
                        booking.attendance?.status === "attended" ? (
                          <Pill tone="brand">已到課</Pill>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="min-w-40 text-sm text-muted-foreground">
                      {booking.parent_note ? <p>聯絡人：{booking.parent_note}</p> : null}
                      {booking.admin_note ? <p>老師：{booking.admin_note}</p> : null}
                      {!booking.parent_note && !booking.admin_note ? "—" : null}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {booking.status === "pending" ? (
                          <>
                            <Button
                              size="sm"
                              onClick={() =>
                                setDialog({
                                  title: "核准這筆申請？",
                                  description: `${who}。核准不會扣堂，補課完成時才會扣除。`,
                                  confirmLabel: "核准",
                                  noteLabel: "給家長／學員的回覆",
                                  onConfirm: (note) => {
                                    setNext("approved");
                                    review.mutate({ id: booking.id, action: "approve", note });
                                  },
                                })
                              }
                            >
                              核准
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                setDialog({
                                  title: "拒絕這筆申請？",
                                  description: `${who}。拒絕後名額會釋出，不會扣堂。`,
                                  confirmLabel: "拒絕申請",
                                  noteLabel: "給家長／學員的回覆",
                                  destructive: true,
                                  onConfirm: (note) => {
                                    setNext("rejected");
                                    review.mutate({ id: booking.id, action: "reject", note });
                                  },
                                })
                              }
                            >
                              拒絕
                            </Button>
                          </>
                        ) : null}
                        {booking.status === "approved" ? (
                          <>
                            {booking.attendance?.status !== "attended" ? (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  setDialog({
                                    title: "登記到課？",
                                    description: `${who}。登記到課不會扣堂，請在補課結束後按「完成補課」。`,
                                    confirmLabel: "登記到課",
                                    onConfirm: (note) =>
                                      attendance.mutate({
                                        id: booking.id,
                                        status: "attended",
                                        note,
                                      }),
                                  })
                                }
                              >
                                登記到課
                              </Button>
                            ) : null}
                            <Button
                              size="sm"
                              onClick={() =>
                                setDialog({
                                  title: "完成補課？",
                                  description: `${who}。確認後將扣除 ${completionCost} 堂，並寫入堂數異動紀錄。`,
                                  confirmLabel: "完成補課",
                                  onConfirm: (note) => {
                                    setNext("completed");
                                    complete.mutate({ id: booking.id, note });
                                  },
                                })
                              }
                            >
                              完成補課
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                setDialog({
                                  title: "登記未到？",
                                  description: `${who}。依目前規則未到${noShowCost > 0 ? `將扣除 ${noShowCost} 堂` : "不扣堂"}，並留下紀錄。`,
                                  confirmLabel: "登記未到",
                                  destructive: true,
                                  onConfirm: (note) => {
                                    setNext("no_show");
                                    attendance.mutate({ id: booking.id, status: "absent", note });
                                  },
                                })
                              }
                            >
                              未到
                            </Button>
                          </>
                        ) : null}
                        {booking.status === "completed" ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              setDialog({
                                title: "取消完成？",
                                description: `${who}。學生其實沒來嗎？${
                                  refunded > 0
                                    ? `確認後會把扣掉的 ${refunded} 堂還回去，請假的課可以重新預約補課。`
                                    : "完成時沒有扣堂，所以不用還回堂數；請假的課可以重新預約補課。"
                                }`,
                                confirmLabel: "取消完成",
                                noteLabel: "取消原因",
                                destructive: true,
                                onConfirm: (note) => {
                                  setNext("cancelled");
                                  cancelCompleted.mutate({ id: booking.id, note });
                                },
                              })
                            }
                          >
                            取消完成
                          </Button>
                        ) : null}
                        {booking.status === "pending" || booking.status === "approved" ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              setDialog({
                                title: "取消這筆預約？",
                                description: `${who}。由老師取消不會扣堂，並會留下紀錄。`,
                                confirmLabel: "取消預約",
                                noteLabel: "取消原因",
                                destructive: true,
                                onConfirm: (note) => {
                                  setNext("cancelled");
                                  review.mutate({ id: booking.id, action: "cancel", note });
                                },
                              })
                            }
                          >
                            取消
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableCard>
      )}
      <NoteDialog config={dialog} pending={pending} onClose={close} />
    </>
  );
}
