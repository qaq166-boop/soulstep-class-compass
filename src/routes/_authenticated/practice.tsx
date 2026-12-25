import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NoteDialog, type NoteDialogConfig } from "@/components/note-dialog";
import { ParentShell } from "@/components/parent-shell";
import { EmptyState, ErrorState, LoadingRows } from "@/components/states";
import { Pill } from "@/components/status-badge";
import { useAction } from "@/hooks/use-action";
import { formatSlot, formatSlotDate, todayInTaipei } from "@/lib/format";
import { excludeDeletedSlots, slotVisibleForStudent, templateLabel } from "@/lib/makeup-slots";
import {
  bookPracticeRecurring,
  bookPracticeSlot,
  cancelPracticeBooking,
} from "@/lib/practice.functions";
import {
  PRACTICE_BOOKING_TYPE_LABEL,
  activePracticeBookings,
  findOneOffPracticeBooking,
  findRecurringPracticeBooking,
  hasRecurringPracticeBooking,
  isBookablePracticeSlot,
  remainingPracticeSeats,
} from "@/lib/practice-slots";
import {
  openPracticeSlotsQuery,
  practiceBookingsQuery,
  practiceSlotTemplatesQuery,
  studentsQuery,
} from "@/lib/queries";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/practice")({
  validateSearch: (search: Record<string, unknown>): { student?: string } => {
    const student = search["student"];
    return { ...(typeof student === "string" ? { student } : {}) };
  },
  head: () => ({
    meta: [{ title: "預約練習｜靈魂所在家長補課管理" }, { name: "robots", content: "noindex" }],
  }),
  component: PracticeBookPage,
});

function PracticeBookPage() {
  const search = Route.useSearch();
  const students = useQuery(studentsQuery());
  const slots = useQuery(openPracticeSlotsQuery());
  const templates = useQuery(practiceSlotTemplatesQuery());
  const bookings = useQuery(practiceBookingsQuery());
  const [dialog, setDialog] = useState<NoteDialogConfig | null>(null);
  const bookSlot = useAction(bookPracticeSlot, "已預約練習", () => setDialog(null));
  const bookWeekly = useAction(bookPracticeRecurring, "已固定預約每週練習", () => setDialog(null));
  const cancel = useAction(cancelPracticeBooking, "已取消練習預約", () => setDialog(null));

  const active = (students.data ?? []).filter((s) => s.is_active);
  const selected = active.find((s) => s.id === search.student) ?? active[0];
  const today = todayInTaipei();
  // Only slots for the selected student's class are shown; a slot with no class set is open to everyone.
  // A student with no class set only ever sees slots with no class set.
  // Soft-deleted slots are filtered out by the query too; this keeps them out even from a stale cache.
  const visibleSlots = excludeDeletedSlots(slots.data ?? []).filter((slot) =>
    slotVisibleForStudent(slot.class_name, selected?.class_name),
  );
  const visibleTemplates = (templates.data ?? []).filter(
    (template) =>
      template.is_active && slotVisibleForStudent(template.class_name, selected?.class_name),
  );
  const myBookings = selected
    ? activePracticeBookings(bookings.data ?? []).filter((b) => b.student_id === selected.id)
    : [];

  return (
    <ParentShell>
      <Link
        to="/home"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden />
        返回
      </Link>
      <h1 className="mt-3 font-display text-2xl font-semibold">預約練習</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        練習不扣堂、不限次數，預約後直接確認，不用等老師審核。固定預約每週都會算你一份，直到你在這裡取消。
      </p>

      <div className="mt-6">
        {students.isPending || slots.isPending || templates.isPending || bookings.isPending ? (
          <LoadingRows rows={4} />
        ) : students.isError || slots.isError || templates.isError || bookings.isError ? (
          <ErrorState
            onRetry={() => {
              void students.refetch();
              void slots.refetch();
              void templates.refetch();
              void bookings.refetch();
            }}
          />
        ) : !selected ? (
          <EmptyState
            title="目前沒有可預約的學生"
            hint="帳號尚未綁定學生，或學生資料已停用，請聯絡教室老師。"
          />
        ) : (
          <div className="space-y-8">
            {active.length > 1 ? (
              <div>
                <p className="mb-2 text-sm font-medium">為哪位孩子預約？</p>
                <div className="flex flex-wrap gap-2">
                  {active.map((student) => (
                    <Link
                      key={student.id}
                      to="/practice"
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
            {!selected.class_name ? (
              <p className="text-sm text-muted-foreground">
                這個孩子尚未設定班級，只會顯示不限班級的練習時段；請聯絡老師設定班級。
              </p>
            ) : null}

            <section className="space-y-3">
              <h2 className="font-display text-xl font-semibold">我的練習預約</h2>
              {myBookings.length === 0 ? (
                <EmptyState
                  title="目前沒有練習預約"
                  hint="下面選一個固定每週時段或單次時段，就能預約練習。"
                />
              ) : (
                <ul className="space-y-3">
                  {myBookings.map((booking) => {
                    const isRecurring = booking.booking_type === "recurring";
                    const when = isRecurring
                      ? booking.template
                        ? templateLabel(booking.template)
                        : "固定練習時段"
                      : booking.slot
                        ? formatSlot(booking.slot)
                        : "時段資料已不存在";
                    const location = isRecurring
                      ? booking.template?.location
                      : booking.slot?.location;
                    return (
                      <li
                        key={booking.id}
                        className="rounded-xl border border-border bg-card px-4 py-3"
                      >
                        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                          <div className="min-w-0">
                            <p className="font-medium">{when}</p>
                            <p className="mt-1">
                              <Pill tone="brand">
                                {PRACTICE_BOOKING_TYPE_LABEL[booking.booking_type]}
                              </Pill>
                            </p>
                            {location ? (
                              <p className="mt-0.5 flex items-center gap-1 text-sm text-muted-foreground">
                                <MapPin className="size-3.5 shrink-0" aria-hidden />
                                <span className="truncate">{location}</span>
                              </p>
                            ) : null}
                            <p className="mt-1 text-xs text-muted-foreground">
                              預約於 {formatSlotDate(booking.booked_at.slice(0, 10))}
                            </p>
                          </div>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              setDialog({
                                title: isRecurring ? "取消固定每週預約？" : "取消這筆練習預約？",
                                description: isRecurring
                                  ? `${selected.name} ${when}。取消後之後每週都不再算你一份，名額會釋出。`
                                  : `${selected.name} ${when}。取消後名額會釋出。`,
                                confirmLabel: "確認取消",
                                destructive: true,
                                hideNote: true,
                                onConfirm: () => cancel.mutate({ bookingId: booking.id, note: "" }),
                              })
                            }
                          >
                            {isRecurring ? "取消固定預約" : "取消預約"}
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section className="space-y-3">
              <h2 className="font-display text-xl font-semibold">固定每週練習</h2>
              <p className="text-sm text-muted-foreground">
                選一個每週固定的時間，之後每週都算你一份，直到取消為止。
              </p>
              {visibleTemplates.length === 0 ? (
                <EmptyState
                  title="目前沒有固定練習時段"
                  hint={
                    selected.class_name
                      ? `這個孩子是${selected.class_name}，目前開放的固定時段都不是這個班的，請等老師開放對應班級的時段。`
                      : "這個孩子尚未設定班級，只會顯示不限班級的時段，請聯絡老師設定班級。"
                  }
                />
              ) : (
                <ul className="space-y-3">
                  {visibleTemplates.map((template) => {
                    const mine = findRecurringPracticeBooking(
                      bookings.data ?? [],
                      template.id,
                      selected.id,
                    );
                    return (
                      <li
                        key={template.id}
                        className="rounded-xl border border-border bg-card px-4 py-4 shadow-soft"
                      >
                        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                          <div className="min-w-0">
                            <p className="font-semibold">{templateLabel(template)}</p>
                            <p className="mt-1">
                              <Pill tone="brand">{template.class_name ?? "不限班級"}</Pill>
                            </p>
                            {template.location ? (
                              <p className="mt-0.5 flex items-center gap-1 text-sm text-muted-foreground">
                                <MapPin className="size-3.5 shrink-0" aria-hidden />
                                <span className="truncate">{template.location}</span>
                              </p>
                            ) : null}
                            <p className="mt-1 text-sm text-muted-foreground">
                              名額 {template.capacity} 人
                            </p>
                          </div>
                          {mine ? (
                            <span className="text-sm text-muted-foreground">已固定預約</span>
                          ) : (
                            <Button
                              className="h-11 bg-brand px-6 text-brand-foreground hover:bg-brand/90"
                              onClick={() =>
                                setDialog({
                                  title: "固定預約每週練習",
                                  description: `${selected.name} ${templateLabel(template)}${template.location ? ` ${template.location}` : ""}。之後每週都算你一份，直到你在「我的練習預約」取消。`,
                                  confirmLabel: "確認固定預約",
                                  hideNote: true,
                                  onConfirm: () =>
                                    bookWeekly.mutate({
                                      templateId: template.id,
                                      studentId: selected.id,
                                    }),
                                })
                              }
                            >
                              固定預約
                            </Button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section className="space-y-3">
              <h2 className="font-display text-xl font-semibold">單次練習時段</h2>
              <p className="text-sm text-muted-foreground">
                只來某一天的話，直接預約那一天的時段。
              </p>
              {visibleSlots.length === 0 ? (
                slots.data.length > 0 ? (
                  <EmptyState
                    title="目前沒有符合班級的練習時段"
                    hint={
                      selected.class_name
                        ? `這個孩子是${selected.class_name}，目前開放的時段都不是這個班的，請等老師開放對應班級的時段。`
                        : "這個孩子尚未設定班級，只會顯示不限班級的時段，請聯絡老師設定班級。"
                    }
                  />
                ) : (
                  <EmptyState
                    title="目前沒有開放的練習時段"
                    hint="老師開放新的時段後會顯示在這裡，請稍後再回來查看。"
                  />
                )
              ) : (
                <ul className="space-y-3">
                  {visibleSlots.map((slot) => {
                    const remaining = remainingPracticeSeats(slot);
                    const mine = findOneOffPracticeBooking(
                      bookings.data ?? [],
                      slot.id,
                      selected.id,
                    );
                    const recurring = hasRecurringPracticeBooking(
                      bookings.data ?? [],
                      slot.template_id,
                      selected.id,
                    );
                    const bookable = isBookablePracticeSlot(slot, today);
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
                        <div className="mt-3 flex items-center justify-end gap-2">
                          {mine ? (
                            <span className="text-sm text-muted-foreground">已預約</span>
                          ) : recurring ? (
                            <span className="text-sm text-muted-foreground">
                              已固定預約這個時段
                            </span>
                          ) : (
                            <Button
                              className="h-11 bg-brand px-6 text-brand-foreground hover:bg-brand/90"
                              disabled={!bookable}
                              onClick={() =>
                                setDialog({
                                  title: "預約練習",
                                  description: `${selected.name} ${formatSlot(slot)}${slot.location ? ` ${slot.location}` : ""}。練習不扣堂，預約後直接確認。`,
                                  confirmLabel: "確認預約",
                                  hideNote: true,
                                  onConfirm: () =>
                                    bookSlot.mutate({
                                      slotId: slot.id,
                                      studentId: selected.id,
                                    }),
                                })
                              }
                            >
                              預約
                            </Button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>
        )}
      </div>
      <NoteDialog
        config={dialog}
        pending={bookSlot.isPending || bookWeekly.isPending || cancel.isPending}
        onClose={() => setDialog(null)}
      />
    </ParentShell>
  );
}
