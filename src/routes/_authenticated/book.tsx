import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { NoteDialog, type NoteDialogConfig } from "@/components/note-dialog";
import { ParentShell } from "@/components/parent-shell";
import { EmptyState, ErrorState, LoadingRows } from "@/components/states";
import { BookingStatusBadge, Pill } from "@/components/status-badge";
import { useAction } from "@/hooks/use-action";
import { usePeriodCounts } from "@/hooks/use-period-counts";
import { currentMonthInTaipei, periodBoundsForMonth } from "@/lib/class-calendar";
import { formatSlot, formatSlotDate, hm } from "@/lib/format";
import { excludeDeletedSlots, slotVisibleForStudent } from "@/lib/makeup-slots";
import { requestBooking } from "@/lib/parent.functions";
import { bookingsQuery, leaveSessionsQuery, openSlotsQuery, studentsQuery } from "@/lib/queries";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/book")({
  validateSearch: (search: Record<string, unknown>): { student?: string; session?: string } => {
    const student = search["student"];
    const session = search["session"];
    return {
      ...(typeof student === "string" ? { student } : {}),
      ...(typeof session === "string" ? { session } : {}),
    };
  },
  head: () => ({
    meta: [{ title: "預約補課｜靈魂所在家長補課管理" }, { name: "robots", content: "noindex" }],
  }),
  component: BookPage,
});

const HOLDING = ["pending", "approved", "completed", "no_show"];
/** A leave already tied to one of these bookings cannot be picked again. */
const MAKEUP_TAKEN = ["pending", "approved", "completed"];

function BookPage() {
  const search = Route.useSearch();
  const students = useQuery(studentsQuery());
  const slots = useQuery(openSlotsQuery());
  const bookings = useQuery(bookingsQuery());
  const [dialog, setDialog] = useState<NoteDialogConfig | null>(null);
  const request = useAction(requestBooking, "已送出補課申請，請等候老師審核", () =>
    setDialog(null),
  );

  const active = (students.data ?? []).filter((s) => s.is_active);
  const selected = active.find((s) => s.id === search.student) ?? active[0];
  // The remaining classes shown here are this month's billing period, counted from its
  // sessions — the same number as the home card. The global ledger balance can be higher
  // (manual top-ups), which used to make this page disagree with home.
  const periodBounds = periodBoundsForMonth(selected?.plan ?? "monthly", currentMonthInTaipei());
  const { counts: periodCounts, isError: periodError } = usePeriodCounts(
    selected?.id ?? "",
    selected?.plan ?? "monthly",
    periodBounds,
    selected !== undefined,
    selected?.balance,
  );
  const remaining = periodError ? (selected?.balance ?? null) : (periodCounts?.remaining ?? null);
  const leaves = useQuery({
    ...leaveSessionsQuery(selected?.id ?? ""),
    enabled: selected !== undefined,
  });
  const [pickedLeave, setPickedLeave] = useState<string>();
  const takenLeaves = new Set(
    (bookings.data ?? [])
      .filter((b) => MAKEUP_TAKEN.includes(b.status))
      .map((b) => b.makeup_for_session_id),
  );
  const openLeaves = (leaves.data ?? []).filter((leave) => !takenLeaves.has(leave.id));
  const makeupFor = openLeaves.find((leave) => leave.id === (pickedLeave ?? search.session));
  // Only slots for the selected student's class are shown; a slot with no class set is open to everyone.
  // A student with no class set only ever sees slots with no class set.
  // Soft-deleted slots are filtered out by the query too; this keeps them out even from a stale cache.
  const visibleSlots = excludeDeletedSlots(slots.data ?? []).filter((slot) =>
    slotVisibleForStudent(slot.class_name, selected?.class_name),
  );

  return (
    <ParentShell>
      <Link
        to="/home"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden />
        返回
      </Link>
      <h1 className="mt-3 font-display text-2xl font-semibold">預約補課</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        送出申請不會扣堂，老師確認補課完成後才會扣除堂數。
      </p>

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
          <EmptyState
            title="目前沒有可預約的學生"
            hint="帳號尚未綁定學生，或學生資料已停用，請聯絡教室老師。"
          />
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
                剩餘 <strong className="font-display text-2xl">{remaining ?? "–"}</strong> 堂
              </span>
            </div>
            {!selected.class_name ? (
              <p className="text-sm text-muted-foreground">
                這個孩子尚未設定班級，只會顯示不限班級的補課時段；請聯絡老師設定班級。
              </p>
            ) : null}

            {openLeaves.length > 0 ? (
              <div>
                <Label htmlFor="makeup-for">補哪一天的課？</Label>
                <Select value={makeupFor?.id ?? "none"} onValueChange={setPickedLeave}>
                  <SelectTrigger id="makeup-for" className="mt-1.5">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">不指定</SelectItem>
                    {openLeaves.map((leave) => (
                      <SelectItem key={leave.id} value={leave.id}>
                        {formatSlotDate(leave.class_date)} {hm(leave.start_time)} 請假的課
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}

            {visibleSlots.length === 0 ? (
              slots.data.length > 0 ? (
                <EmptyState
                  title="目前沒有符合班級的補課時段"
                  hint={
                    selected.class_name
                      ? `這個孩子是${selected.class_name}，目前開放的時段都不是這個班的，請等老師開放對應班級的時段。`
                      : "這個孩子尚未設定班級，只會顯示不限班級的時段，請聯絡老師設定班級。"
                  }
                />
              ) : (
                <EmptyState
                  title="目前沒有開放的補課時段"
                  hint="老師開放新的時段後會顯示在這裡，請稍後再回來查看。"
                />
              )
            ) : (
              <ul className="space-y-3">
                {visibleSlots.map((slot) => {
                  const remaining = slot.capacity - slot.booked_count;
                  const mine = bookings.data.find(
                    (b) =>
                      b.slot_id === slot.id &&
                      b.student_id === selected.id &&
                      HOLDING.includes(b.status),
                  );
                  return (
                    <li
                      key={slot.id}
                      className="rounded-xl border border-border bg-card px-4 py-4 shadow-soft"
                    >
                      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                        <div className="min-w-0">
                          <p className="font-semibold">{formatSlot(slot)}</p>
                          <p className="mt-1">
                            <Pill tone="brand">{slot.class_name ?? "不限班級"}</Pill>
                          </p>
                          {slot.location ? (
                            <p className="mt-0.5 flex items-center gap-1 text-sm text-muted-foreground">
                              <MapPin className="size-3.5 shrink-0" aria-hidden />
                              <span className="truncate">{slot.location}</span>
                            </p>
                          ) : null}
                        </div>
                        {remaining > 0 ? (
                          <Pill tone="success">剩 {remaining} 個名額</Pill>
                        ) : (
                          <Pill tone="muted">已額滿</Pill>
                        )}
                      </div>
                      {slot.note ? (
                        <p className="mt-2 text-sm text-muted-foreground">{slot.note}</p>
                      ) : null}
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
                                description: `${selected.name} ${formatSlot(slot)}${slot.location ? ` ${slot.location}` : ""}${
                                  makeupFor
                                    ? `。補 ${formatSlotDate(makeupFor.class_date)} 請假的課`
                                    : ""
                                }`,
                                confirmLabel: "送出申請",
                                noteLabel: "給老師的備註",
                                onConfirm: (note) =>
                                  request.mutate({
                                    slotId: slot.id,
                                    studentId: selected.id,
                                    note,
                                    ...(makeupFor ? { sessionId: makeupFor.id } : {}),
                                  }),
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
