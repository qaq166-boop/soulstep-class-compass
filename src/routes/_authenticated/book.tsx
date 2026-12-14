import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NoteDialog, type NoteDialogConfig } from "@/components/note-dialog";
import { ParentShell } from "@/components/parent-shell";
import { EmptyState, ErrorState, LoadingRows } from "@/components/states";
import { BookingStatusBadge, Pill } from "@/components/status-badge";
import { useAction } from "@/hooks/use-action";
import { formatSlot } from "@/lib/format";
import { requestBooking } from "@/lib/parent.functions";
import { bookingsQuery, openSlotsQuery, studentsQuery } from "@/lib/queries";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/book")({
  validateSearch: (search: Record<string, unknown>): { student?: string } => {
    const value = search["student"];
    return typeof value === "string" ? { student: value } : {};
  },
  head: () => ({ meta: [{ title: "預約補課｜靈魂所在家長補課管理" }, { name: "robots", content: "noindex" }] }),
  component: BookPage,
});

const HOLDING = ["pending", "approved", "completed", "no_show"];

function BookPage() {
  const search = Route.useSearch();
  const students = useQuery(studentsQuery());
  const slots = useQuery(openSlotsQuery());
  const bookings = useQuery(bookingsQuery());
  const [dialog, setDialog] = useState<NoteDialogConfig | null>(null);
  const request = useAction(requestBooking, "已送出補課申請，請等候老師審核", () => setDialog(null));

  const active = (students.data ?? []).filter((s) => s.is_active);
  const selected = active.find((s) => s.id === search.student) ?? active[0];

  return (
    <ParentShell>
      <Link to="/home" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden />
        返回
      </Link>
      <h1 className="mt-3 font-display text-2xl font-semibold">預約補課</h1>
      <p className="mt-1 text-sm text-muted-foreground">送出申請不會扣堂，老師確認補課完成後才會扣除堂數。</p>

      <div className="mt-6">
        {students.isPending || slots.isPending || bookings.isPending ? (
          <LoadingRows rows={4} />
        ) : students.isError || slots.isError || bookings.isError ? (
          <ErrorState
            onRetry={() => {
              void students.refetch();
              void slots.refetch();
              void bookings.refetch();
            }}
          />
        ) : !selected ? (
          <EmptyState title="目前沒有可預約的孩子" hint="帳號尚未綁定孩子，或孩子的資料已停用，請聯絡教室老師。" />
        ) : (
          <div className="space-y-5">
            {active.length > 1 ? (
              <div>
                <p className="mb-2 text-sm font-medium">為哪位孩子預約？</p>
                <div className="flex flex-wrap gap-2">
                  {active.map((student) => (
                    <Link
                      key={student.id}
                      to="/book"
                      search={{ student: student.id }}
                      aria-current={student.id === selected.id ? "true" : undefined}
                      className={cn(
                        "rounded-full border px-4 py-2 text-sm font-medium transition-colors",
                        student.id === selected.id
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-card text-foreground hover:bg-accent",
                      )}
                    >
                      {student.name}
                    </Link>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="flex items-center justify-between rounded-xl bg-brand-soft px-4 py-3 text-brand-ink">
              <span className="font-medium">{selected.name}</span>
              <span>
                剩餘 <strong className="font-display text-2xl">{selected.balance}</strong> 堂
              </span>
            </div>

            {slots.data.length === 0 ? (
              <EmptyState title="目前沒有開放的補課時段" hint="老師開放新的時段後會顯示在這裡，請稍後再回來查看。" />
            ) : (
              <ul className="space-y-3">
                {slots.data.map((slot) => {
                  const remaining = slot.capacity - slot.booked_count;
                  const mine = bookings.data.find(
                    (b) => b.slot_id === slot.id && b.student_id === selected.id && HOLDING.includes(b.status),
                  );
                  return (
                    <li key={slot.id} className="rounded-xl border border-border bg-card px-4 py-4 shadow-soft">
                      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                        <div className="min-w-0">
                          <p className="font-semibold">{formatSlot(slot)}</p>
                          {slot.location ? (
                            <p className="mt-0.5 flex items-center gap-1 text-sm text-muted-foreground">
                              <MapPin className="size-3.5 shrink-0" aria-hidden />
                              <span className="truncate">{slot.location}</span>
                            </p>
                          ) : null}
                        </div>
                        {remaining > 0 ? <Pill tone="success">剩 {remaining} 個名額</Pill> : <Pill tone="muted">已額滿</Pill>}
                      </div>
                      {slot.note ? <p className="mt-2 text-sm text-muted-foreground">{slot.note}</p> : null}
                      <div className="mt-3 flex items-center justify-end gap-2">
                        {mine ? (
                          <>
                            <span className="text-sm text-muted-foreground">已申請</span>
                            <BookingStatusBadge status={mine.status} />
                          </>
                        ) : (
                          <Button
                            className="h-11 bg-brand px-6 text-brand-foreground hover:bg-brand/90"
                            disabled={remaining <= 0}
                            onClick={() =>
                              setDialog({
                                title: "送出補課申請",
                                description: `${selected.name}　${formatSlot(slot)}${slot.location ? `　${slot.location}` : ""}`,
                                confirmLabel: "送出申請",
                                noteLabel: "給老師的備註",
                                onConfirm: (note) =>
                                  request.mutate({ slotId: slot.id, studentId: selected.id, note }),
                              })
                            }
                          >
                            申請這個時段
                          </Button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>
      <NoteDialog config={dialog} pending={request.isPending} onClose={() => setDialog(null)} />
    </ParentShell>
  );
}
