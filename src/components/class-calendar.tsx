import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CalendarPlus, Check, ChevronLeft, ChevronRight, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ErrorState, LoadingRows } from "@/components/states";
import { BookingStatusBadge } from "@/components/status-badge";
import { useAction } from "@/hooks/use-action";
import type { Database } from "@/integrations/supabase/types";
import {
  beforeLeaveCutoff,
  classStart,
  currentMonthInTaipei,
  isLeave,
  LEAVE_CUTOFF_HOURS,
  LEAVE_REASONS,
  makeupsByDate,
  monthGrid,
  monthLabel,
  SESSION_STATUS_LABEL,
  shiftMonth,
  WEEKDAY_NAMES,
  type SessionStatus,
} from "@/lib/class-calendar";
import { formatSlotDate, hm } from "@/lib/format";
import { cancelLeave, requestLeave } from "@/lib/parent.functions";
import { sessionsQuery } from "@/lib/queries";
import { cn } from "@/lib/utils";

type CalendarStudent = { id: string; name: string };
type Session = {
  id: string;
  student_id: string;
  class_date: string;
  start_time: string;
  end_time: string;
  location: string | null;
  status: SessionStatus;
  leave_reason: string | null;
  attendance_note: string | null;
};

type Makeup = {
  id: string;
  student_id: string;
  status: Database["public"]["Enums"]["booking_status"];
  admin_note: string | null;
  slot: { slot_date: string; start_time: string; end_time: string; location: string | null } | null;
  makeup_for: { class_date: string } | null;
};

const makeupText = (booking: Makeup) =>
  booking.status === "completed" ? "補課完成" : booking.status === "no_show" ? "補課未到" : `補課 ${booking.slot ? hm(booking.slot.start_time) : ""}`;

function MakeupMark({ booking }: { booking: Makeup }) {
  if (booking.status === "completed" || booking.status === "no_show") {
    return (
      <span className={cn("text-[10px] font-medium leading-4 whitespace-nowrap", booking.status === "completed" ? "text-primary" : "text-muted-foreground")}>
        {makeupText(booking)}
      </span>
    );
  }
  return (
    <span className="flex flex-col items-center text-[10px] font-medium leading-3 text-success-ink">
      <span className="flex items-center gap-0.5">
        <span className="size-2 rounded-full bg-success-ink" aria-hidden />
        補課
      </span>
      {booking.slot ? hm(booking.slot.start_time) : null}
    </span>
  );
}

function DayMark({ status }: { status: SessionStatus }) {
  if (status === "scheduled") return <span className="size-2.5 rounded-full bg-success-ink" aria-hidden />;
  if (isLeave(status)) {
    return <span className="rounded-full bg-brand px-1.5 text-[11px] font-semibold leading-5 text-brand-foreground">假</span>;
  }
  if (status === "attended") return <Check className="size-4 text-muted-foreground" aria-hidden />;
  if (status === "makeup_completed") {
    return <span className="rounded-full bg-primary px-1 text-[10px] font-medium leading-5 whitespace-nowrap text-primary-foreground">已補課</span>;
  }
  return (
    <span className="rounded-full bg-muted px-1 text-[10px] leading-5 whitespace-nowrap text-muted-foreground">
      {status === "absent" ? "未到" : "停課"}
    </span>
  );
}

function SessionDialog({
  date,
  session,
  makeups,
  student,
  onClose,
}: {
  date: string | undefined;
  session: Session | undefined;
  makeups: Makeup[];
  student: CalendarStudent;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("none");
  const [detail, setDetail] = useState("");
  const leave = useAction(requestLeave, "已請假，這堂課不會扣堂");
  const withdraw = useAction(cancelLeave, "已取消請假", onClose);
  const sessionId = session?.id;

  useEffect(() => {
    setReason("none");
    setDetail("");
  }, [sessionId]);

  const pending = leave.isPending || withdraw.isPending;
  const open = date !== undefined;
  const canChange = session ? beforeLeaveCutoff(session) : false;
  const started = session ? classStart(session).getTime() <= Date.now() : false;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !pending && onClose()}>
      <DialogContent className="max-w-md">
        {date ? (
          <>
            <DialogHeader>
              <DialogTitle>
                {student.name}　{formatSlotDate(date)}
              </DialogTitle>
              <DialogDescription>
                {session
                  ? `${hm(session.start_time)}–${hm(session.end_time)}　${SESSION_STATUS_LABEL[session.status]}`
                  : "這一天有補課預約"}
              </DialogDescription>
            </DialogHeader>
            {session?.location ? (
              <p className="flex items-center gap-1 text-sm text-muted-foreground">
                <MapPin className="size-3.5 shrink-0" aria-hidden />
                {session.location}
              </p>
            ) : null}

            {!session ? null : session.status === "scheduled" && canChange ? (
              <form
                className="space-y-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  const text = [reason === "none" ? "" : reason, detail.trim()].filter((part) => part !== "").join("：");
                  leave.mutate({ sessionId: session.id, reason: text });
                }}
              >
                <div>
                  <Label htmlFor="leave-reason">請假原因（選填）</Label>
                  <Select value={reason} onValueChange={setReason}>
                    <SelectTrigger id="leave-reason" className="mt-1.5">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">不指定</SelectItem>
                      {LEAVE_REASONS.map((item) => (
                        <SelectItem key={item} value={item}>
                          {item}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label htmlFor="leave-detail">補充說明（選填）</Label>
                  <Textarea id="leave-detail" className="mt-1.5" value={detail} maxLength={200} onChange={(e) => setDetail(e.target.value)} />
                </div>
                <p className="text-xs text-muted-foreground">
                  請假送出後立即成立，不會扣堂。上課前 {LEAVE_CUTOFF_HOURS} 小時截止。
                </p>
                <DialogFooter className="gap-2">
                  <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
                    返回
                  </Button>
                  <Button type="submit" disabled={pending}>
                    {leave.isPending ? "送出中…" : "送出請假"}
                  </Button>
                </DialogFooter>
              </form>
            ) : session.status === "scheduled" ? (
              <p className="rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">
                {started
                  ? "這堂課已經開始或結束，無法在網站請假。"
                  : `已超過請假截止時間（上課前 ${LEAVE_CUTOFF_HOURS} 小時），請直接聯絡老師。`}
              </p>
            ) : isLeave(session.status) ? (
              <div className="space-y-4">
                <p className="rounded-md bg-brand-soft px-3 py-2 text-sm text-brand-ink">
                  已請假，這堂課不會扣堂。{session.leave_reason ? `原因：${session.leave_reason}` : "未填寫原因。"}
                </p>
                <DialogFooter className="gap-2">
                  {canChange ? (
                    <Button type="button" variant="outline" disabled={pending} onClick={() => withdraw.mutate({ sessionId: session.id })}>
                      {withdraw.isPending ? "處理中…" : "取消請假"}
                    </Button>
                  ) : null}
                  <Button asChild className="bg-brand text-brand-foreground hover:bg-brand/90">
                    <Link to="/book" search={{ student: student.id, session: session.id }}>
                      <CalendarPlus aria-hidden />
                      去預約補課
                    </Link>
                  </Button>
                </DialogFooter>
              </div>
            ) : (
              <p className="rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">
                {session.status === "attended"
                  ? "已上課，扣 1 堂。"
                  : session.status === "makeup_completed"
                    ? "這堂課已請假，並已完成補課。"
                    : session.status === "absent"
                      ? "老師登記為未到，沒有扣堂。"
                      : "這堂課已由老師取消，不會扣堂。"}
                {session.attendance_note ? `　老師備註：${session.attendance_note}` : ""}
              </p>
            )}

            {makeups.map((booking) => (
              <div key={booking.id} className="space-y-1 rounded-md border border-border px-3 py-2 text-sm">
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                  <p className="font-medium">
                    補課　{booking.slot ? `${hm(booking.slot.start_time)}–${hm(booking.slot.end_time)}` : ""}
                  </p>
                  <BookingStatusBadge status={booking.status} />
                </div>
                {booking.slot?.location ? (
                  <p className="flex items-center gap-1 text-muted-foreground">
                    <MapPin className="size-3.5 shrink-0" aria-hidden />
                    {booking.slot.location}
                  </p>
                ) : null}
                <p className="text-muted-foreground">
                  {booking.makeup_for ? `補 ${formatSlotDate(booking.makeup_for.class_date)} 請假的課` : "沒有指定補哪一天的課"}
                </p>
                {booking.admin_note ? <p className="text-muted-foreground">老師回覆：{booking.admin_note}</p> : null}
              </div>
            ))}
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/** Month calendar of one student's classes; tapping a class day opens its details and the leave form. */
export function ClassCalendar({
  students,
  bookings = [],
  month: monthProp,
  onMonthChange,
}: {
  students: CalendarStudent[];
  bookings?: Makeup[];
  /** Viewed month ("2026-12"). When given with onMonthChange, the parent owns it so the counters above can follow the same month. */
  month?: string;
  onMonthChange?: (month: string) => void;
}) {
  const [pickedStudent, setPickedStudent] = useState<string>();
  const [internalMonth, setInternalMonth] = useState(currentMonthInTaipei);
  const month = monthProp ?? internalMonth;
  const changeMonth = (delta: number) => {
    const next = shiftMonth(month, delta);
    if (onMonthChange) onMonthChange(next);
    else setInternalMonth(next);
  };
  const [selectedDate, setSelectedDate] = useState<string>();
  const student = students.find((item) => item.id === pickedStudent) ?? students[0];
  const sessions = useQuery({ ...sessionsQuery(student?.id ?? "", month, true), enabled: student !== undefined });

  if (!student) return null;
  const byDate = new Map((sessions.data ?? []).map((session) => [session.class_date, session]));
  const makeups = makeupsByDate(bookings, student.id);
  const selectedSession = selectedDate ? byDate.get(selectedDate) : undefined;
  const selectedMakeups = selectedDate ? (makeups.get(selectedDate) ?? []) : [];
  const dialogDate = selectedSession || selectedMakeups.length > 0 ? selectedDate : undefined;

  return (
    <section aria-labelledby="calendar-heading" className="space-y-3">
      <h2 id="calendar-heading" className="font-display text-xl font-semibold">
        上課日曆
      </h2>
      {students.length > 1 ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label="選擇學生">
          {students.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={item.id === student.id}
              onClick={() => {
                setPickedStudent(item.id);
                setSelectedDate(undefined);
              }}
              className={cn(
                "rounded-full border px-4 py-2 text-sm font-medium transition-colors",
                item.id === student.id
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-foreground hover:bg-accent",
              )}
            >
              {item.name}
            </button>
          ))}
        </div>
      ) : null}

      <div className="rounded-2xl border border-border bg-card p-4 shadow-soft">
        <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2">
          <Button variant="outline" size="icon" aria-label="上個月" onClick={() => changeMonth(-1)}>
            <ChevronLeft aria-hidden />
          </Button>
          <p className="text-center font-display text-lg font-semibold" aria-live="polite">
            {monthLabel(month)}
          </p>
          <Button variant="outline" size="icon" aria-label="下個月" onClick={() => changeMonth(1)}>
            <ChevronRight aria-hidden />
          </Button>
        </div>

        <div className="mt-4">
          {sessions.isPending ? (
            <LoadingRows rows={3} />
          ) : sessions.isError ? (
            <ErrorState onRetry={() => void sessions.refetch()} />
          ) : (
            <>
              <div className="grid grid-cols-7 text-center text-xs text-muted-foreground">
                {WEEKDAY_NAMES.map((name) => (
                  <span key={name} className="py-1">
                    {name}
                  </span>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1">
                {monthGrid(month)
                  .flat()
                  .map((date, index) => {
                    if (!date) return <span key={`blank-${index}`} />;
                    const session = byDate.get(date);
                    const day = Number(date.slice(8));
                    const dayMakeups = makeups.get(date) ?? [];
                    if (!session && dayMakeups.length === 0) {
                      return (
                        <span key={date} className="flex min-h-14 flex-col items-center rounded-lg pt-1.5 text-sm text-muted-foreground">
                          {day}
                        </span>
                      );
                    }
                    return (
                      <button
                        key={date}
                        type="button"
                        aria-label={`${formatSlotDate(date)} ${[...(session ? [SESSION_STATUS_LABEL[session.status]] : []), ...dayMakeups.map(makeupText)].join("、")}`}
                        onClick={() => setSelectedDate(date)}
                        className={cn(
                          "flex min-h-14 flex-col items-center gap-1 rounded-lg border pt-1.5 pb-1 text-sm font-semibold transition-colors hover:bg-accent",
                          session && isLeave(session.status) ? "border-brand/40 bg-brand-soft" : "border-border bg-secondary/60",
                        )}
                      >
                        {day}
                        {session ? <DayMark status={session.status} /> : null}
                        {dayMakeups.map((booking) => (
                          <MakeupMark key={booking.id} booking={booking} />
                        ))}
                      </button>
                    );
                  })}
              </div>
              {sessions.data.length === 0 ? (
                <p className="mt-3 text-center text-sm text-muted-foreground">這個月沒有排定的課。</p>
              ) : null}
              <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <li className="flex items-center gap-1.5">
                  <DayMark status="scheduled" /> 有課
                </li>
                <li className="flex items-center gap-1.5">
                  <DayMark status="leave_approved" /> 已請假
                </li>
                <li className="flex items-center gap-1.5">
                  <DayMark status="attended" /> 已上課
                </li>
                <li className="flex items-center gap-1.5">
                  <DayMark status="makeup_completed" />
                </li>
                <li className="flex items-center gap-1.5">
                  <span className="flex items-center gap-0.5 font-medium text-success-ink">
                    <span className="size-2 rounded-full bg-success-ink" aria-hidden />
                    補課
                  </span>
                  補課預約（含時間）
                </li>
              </ul>
            </>
          )}
        </div>
      </div>

      <SessionDialog date={dialogDate} session={selectedSession} makeups={selectedMakeups} student={student} onClose={() => setSelectedDate(undefined)} />
    </section>
  );
}
