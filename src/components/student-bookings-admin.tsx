import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { TableCard } from "@/components/admin-shell";
import { NoteDialog, type NoteDialogConfig } from "@/components/note-dialog";
import { EmptyState, ErrorState, LoadingRows } from "@/components/states";
import { BookingStatusBadge } from "@/components/status-badge";
import { useAction } from "@/hooks/use-action";
import { cancelCompletedBooking, completeBooking, reviewBooking } from "@/lib/admin.functions";
import { formatDateTime, formatSlot, formatSlotDate } from "@/lib/format";
import { latestMakeupDeduction, refundedClasses } from "@/lib/makeup-slots";
import { bookingsQuery, settingsQuery } from "@/lib/queries";

/** One student's makeup bookings, newest slot first, with the same review and completion actions as the bookings page. */
export function StudentBookings({ studentId }: { studentId: string }) {
  const bookings = useQuery(bookingsQuery({ studentId }));
  const settings = useQuery(settingsQuery());
  const [dialog, setDialog] = useState<NoteDialogConfig | null>(null);
  const close = () => setDialog(null);
  const review = useAction(reviewBooking, "已更新預約狀態", close);
  const complete = useAction(completeBooking, "已登記補課完成並扣除堂數", close);
  const cancelCompleted = useAction(cancelCompletedBooking, "已取消完成並還回堂數", close);
  const completionCost = settings.data?.makeup_completion_deduction ?? 1;

  const slotKey = (booking: { slot: { slot_date: string; start_time: string } | null }) =>
    booking.slot ? `${booking.slot.slot_date} ${booking.slot.start_time}` : "";
  const rows = [...(bookings.data ?? [])].sort((a, b) => slotKey(b).localeCompare(slotKey(a)));

  return (
    <section className="space-y-3">
      <h2 className="font-display text-xl font-semibold">補課預約</h2>
      {bookings.isPending ? (
        <LoadingRows rows={2} />
      ) : bookings.isError ? (
        <ErrorState onRetry={() => void bookings.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          title="這位學生還沒有補課預約"
          hint="家長／學員送出補課申請後，會顯示在這裡。"
        />
      ) : (
        <TableCard>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>補課時間</TableHead>
                <TableHead>補哪一天的課</TableHead>
                <TableHead>狀態</TableHead>
                <TableHead className="text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((booking) => {
                const when = booking.slot ? formatSlot(booking.slot) : "時段資料已不存在";
                // The latest makeup_completed record is what completing actually deducted;
                // a booking completed twice has two (the first was reversed).
                const deduction = latestMakeupDeduction(booking.transactions);
                // What cancelling the completion actually refunds: the live deduction, not
                // the current rule, which the teacher may have changed since completion.
                const refunded = refundedClasses(booking.transactions, completionCost);
                return (
                  <TableRow key={booking.id}>
                    <TableCell className="whitespace-nowrap">
                      <p className="font-medium">{when}</p>
                      <p className="text-xs text-muted-foreground">
                        {booking.slot?.location ?? "未填地點"}
                      </p>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {booking.makeup_for ? (
                        formatSlotDate(booking.makeup_for.class_date)
                      ) : (
                        <span className="text-muted-foreground">未指定</span>
                      )}
                    </TableCell>
                    <TableCell className="min-w-40">
                      <BookingStatusBadge status={booking.status} />
                      {booking.status === "completed" ? (
                        <p className="mt-1 text-xs text-muted-foreground">
                          完成時間：{formatDateTime(deduction?.created_at ?? booking.updated_at)}
                          <br />
                          {deduction && deduction.amount !== 0
                            ? `扣 ${Math.abs(deduction.amount)} 堂，剩餘 ${deduction.balance_after} 堂`
                            : "沒有扣堂"}
                        </p>
                      ) : null}
                      {booking.admin_note ? (
                        <p className="mt-1 text-xs text-muted-foreground">
                          老師：{booking.admin_note}
                        </p>
                      ) : null}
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
                                  description: `${when}。核准不會扣堂，補課完成時才會扣除。`,
                                  confirmLabel: "核准",
                                  noteLabel: "給家長／學員的回覆",
                                  onConfirm: (note) =>
                                    review.mutate({ id: booking.id, action: "approve", note }),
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
                                  description: `${when}。拒絕後名額會釋出，不會扣堂。`,
                                  confirmLabel: "拒絕申請",
                                  noteLabel: "給家長／學員的回覆",
                                  destructive: true,
                                  onConfirm: (note) =>
                                    review.mutate({ id: booking.id, action: "reject", note }),
                                })
                              }
                            >
                              拒絕
                            </Button>
                          </>
                        ) : null}
                        {booking.status === "approved" ? (
                          <Button
                            size="sm"
                            onClick={() =>
                              setDialog({
                                title: "完成補課？",
                                description: `${when}。確認後將扣除 ${completionCost} 堂，並寫入堂數異動紀錄。`,
                                confirmLabel: "完成補課",
                                onConfirm: (note) => complete.mutate({ id: booking.id, note }),
                              })
                            }
                          >
                            完成補課
                          </Button>
                        ) : null}
                        {booking.status === "completed" ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              setDialog({
                                title: "取消完成？",
                                description: `${when}。學生其實沒來嗎？${
                                  refunded > 0
                                    ? `確認後會把扣掉的 ${refunded} 堂還回去，請假的課可以重新預約補課。`
                                    : "完成時沒有扣堂，所以不用還回堂數；請假的課可以重新預約補課。"
                                }`,
                                confirmLabel: "取消完成",
                                noteLabel: "取消原因",
                                destructive: true,
                                onConfirm: (note) =>
                                  cancelCompleted.mutate({ id: booking.id, note }),
                              })
                            }
                          >
                            取消完成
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
      <NoteDialog
        config={dialog}
        pending={review.isPending || complete.isPending || cancelCompleted.isPending}
        onClose={close}
      />
    </section>
  );
}
