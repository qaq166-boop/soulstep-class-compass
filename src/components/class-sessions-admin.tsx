import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { TableCard } from "@/components/admin-shell";
import { DateTextInput } from "@/components/date-field";
import { NoteDialog, type NoteDialogConfig } from "@/components/note-dialog";
import { EmptyState, ErrorState, FieldError, LoadingRows } from "@/components/states";
import { Pill } from "@/components/status-badge";
import { useAction } from "@/hooks/use-action";
import {
  cancelClassSession,
  deleteClassSchedule,
  deleteClassSession,
  generateSessions,
  markClassAttendance,
  rescheduleClassSession,
  restoreClassSession,
  saveSchedule,
  setScheduleActive,
} from "@/lib/admin.functions";
import {
  PLAN_CLASSES,
  SESSION_STATUS_LABEL,
  WEEKDAY_NAMES,
  currentMonthInTaipei,
  isLeave,
  monthBounds,
  monthLabel,
  periodBounds,
  shiftMonth,
  type BillingPlan,
  type SessionStatus,
} from "@/lib/class-calendar";
import { formatSlotDate, hm, isValidDateString, todayInTaipei } from "@/lib/format";
import { schedulesQuery, sessionsQuery } from "@/lib/queries";

export type AdminSession = {
  id: string;
  class_date: string;
  start_time: string;
  end_time: string;
  location: string | null;
  status: SessionStatus;
  leave_reason: string | null;
  attendance_note: string | null;
  student?: { id: string; name: string } | null;
};

const STATUS_TONE: Record<SessionStatus, "success" | "warning" | "muted" | "brand"> = {
  scheduled: "success",
  leave_requested: "brand",
  leave_approved: "brand",
  attended: "muted",
  absent: "warning",
  cancelled: "muted",
  makeup_completed: "muted",
};

export function ScheduleSettings({ studentId, plan }: { studentId: string; plan: BillingPlan }) {
  const schedules = useQuery(schedulesQuery(studentId));
  const queryClient = useQueryClient();
  const [weekday, setWeekday] = useState("6");
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [location, setLocation] = useState("");
  const [effectiveFrom, setEffectiveFrom] = useState(todayInTaipei);
  const [error, setError] = useState<string>();
  const [dialog, setDialog] = useState<NoteDialogConfig | null>(null);
  const add = useAction(saveSchedule, "已新增固定上課時間", () => {
    setStartTime("");
    setEndTime("");
    setLocation("");
  });
  const toggle = useAction(setScheduleActive, "已更新固定上課時間");
  const deleteScheduleCall = useServerFn(deleteClassSchedule);
  const deleteSchedule = useMutation({
    mutationFn: async (id: string) => {
      const result = await deleteScheduleCall({ data: { id } });
      if (!result.ok) throw new Error(result.error);
      return result;
    },
    onSuccess: async ({ removed }) => {
      toast.success(
        removed > 0
          ? `已刪除固定上課時間，一併移除 ${removed} 堂未上課的課`
          : "已刪除固定上課時間，沒有需要一併移除的課",
      );
      setDialog(null);
      await queryClient.invalidateQueries();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "刪除固定上課時間失敗"),
  });

  return (
    <section className="space-y-3">
      <h2 className="font-display text-xl font-semibold">固定上課時間</h2>
      <p className="text-sm text-muted-foreground">
        {plan === "quarterly"
          ? "季費：一季是三期（例如 12/29–3/28），課表依這裡的設定產生，一季只取前十二個上課日（多組固定時間時合在一起算，依日期先後取十二堂）；季中加入只算生效日之後的上課日。"
          : "月費：一期是每月 29 號到下個月 28 號，課表依這裡的設定產生，一期只取前四個上課日（多組固定時間時合在一起算，依日期先後取四堂）。"}
        換時段時請停用舊的、新增一組並填生效日，再按下方的「產生本期課表」：尚未上課的舊時段課會換成新時段，已上課、已請假或已補課的課不會變動。
      </p>
      {schedules.isPending ? (
        <LoadingRows rows={1} />
      ) : schedules.isError ? (
        <ErrorState onRetry={() => void schedules.refetch()} />
      ) : schedules.data.length === 0 ? (
        <EmptyState title="尚未設定固定上課時間" hint="設定後才能產生每期課表。" />
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border bg-card">
          {schedules.data.map((schedule) => (
            <li
              key={schedule.id}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3"
            >
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  每週{WEEKDAY_NAMES[schedule.weekday] ?? "?"} {hm(schedule.start_time)}–
                  {hm(schedule.end_time)}
                  {schedule.is_active ? (
                    <Pill tone="success">啟用中</Pill>
                  ) : (
                    <Pill tone="muted">已停用</Pill>
                  )}
                </p>
                <p className="text-sm text-muted-foreground">
                  {schedule.location ?? "未填地點"}・{formatSlotDate(schedule.effective_from)}{" "}
                  起生效
                </p>
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={toggle.isPending}
                  onClick={() => toggle.mutate({ id: schedule.id, isActive: !schedule.is_active })}
                >
                  {schedule.is_active ? "停用" : "重新啟用"}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive"
                  disabled={deleteSchedule.isPending}
                  onClick={() =>
                    setDialog({
                      title: "刪除這筆固定上課時間？",
                      description: `每週${WEEKDAY_NAMES[schedule.weekday] ?? "?"} ${hm(schedule.start_time)}–${hm(schedule.end_time)}（${formatSlotDate(schedule.effective_from)} 起生效）。刪除後，這筆固定時間會消失；明天以後還沒上、沒有預約或紀錄的課會一併刪除；今天、已上課、有請假、有補課或有紀錄的課會保留，堂數不動。`,
                      confirmLabel: "刪除固定時間",
                      destructive: true,
                      hideNote: true,
                      onConfirm: () => deleteSchedule.mutate(schedule.id),
                    })
                  }
                >
                  刪除
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <form
        noValidate
        className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!startTime || !endTime) return setError("請填寫開始與結束時間");
          if (endTime <= startTime) return setError("結束時間必須晚於開始時間");
          if (!effectiveFrom) return setError("請填寫生效日");
          if (!isValidDateString(effectiveFrom))
            return setError("生效日格式請用 YYYY-MM-DD（例如 2027-01-15）");
          setError(undefined);
          add.mutate({
            studentId,
            weekday: Number(weekday),
            startTime,
            endTime,
            location: location.trim(),
            effectiveFrom,
          });
        }}
      >
        <div className="min-w-0">
          <Label htmlFor="schedule-weekday">星期</Label>
          <Select value={weekday} onValueChange={setWeekday}>
            <SelectTrigger id="schedule-weekday" className="mt-1.5 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {WEEKDAY_NAMES.map((name, index) => (
                <SelectItem key={name} value={String(index)}>
                  週{name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="min-w-0">
          <Label htmlFor="schedule-start">開始時間</Label>
          <Input
            id="schedule-start"
            className="mt-1.5 block w-full min-w-0 max-w-full appearance-none"
            type="time"
            value={startTime}
            onChange={(e) => setStartTime(e.target.value)}
          />
        </div>
        <div className="min-w-0">
          <Label htmlFor="schedule-end">結束時間</Label>
          <Input
            id="schedule-end"
            className="mt-1.5 block w-full min-w-0 max-w-full appearance-none"
            type="time"
            value={endTime}
            onChange={(e) => setEndTime(e.target.value)}
          />
        </div>
        <div className="min-w-0">
          <Label htmlFor="schedule-location">地點（選填）</Label>
          <Input
            id="schedule-location"
            className="mt-1.5"
            value={location}
            maxLength={100}
            onChange={(e) => setLocation(e.target.value)}
          />
        </div>
        <div className="min-w-0">
          <Label htmlFor="schedule-from">生效日</Label>
          <DateTextInput
            id="schedule-from"
            className="mt-1.5 block w-full min-w-0 max-w-full appearance-none"
            value={effectiveFrom}
            onChange={(e) => setEffectiveFrom(e.target.value)}
          />
        </div>
        <div className="min-w-0 sm:col-span-2">
          <FieldError message={error} />
          <Button type="submit" className="mt-1 w-full sm:w-auto" disabled={add.isPending}>
            {add.isPending ? "儲存中…" : "新增固定時間"}
          </Button>
        </div>
      </form>

      <NoteDialog
        config={dialog}
        pending={deleteSchedule.isPending}
        onClose={() => setDialog(null)}
      />
    </section>
  );
}

function RescheduleDialog({
  session,
  onClose,
}: {
  session: AdminSession | null;
  onClose: () => void;
}) {
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [location, setLocation] = useState("");
  const [error, setError] = useState<string>();
  const save = useAction(rescheduleClassSession, "已調整這堂課的時間", onClose);

  useEffect(() => {
    if (!session) return;
    setStartTime(hm(session.start_time));
    setEndTime(hm(session.end_time));
    setLocation(session.location ?? "");
    setError(undefined);
  }, [session]);

  return (
    <Dialog open={session !== null} onOpenChange={(next) => !next && !save.isPending && onClose()}>
      <DialogContent className="max-w-md">
        {session ? (
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (!startTime || !endTime || endTime <= startTime)
                return setError("結束時間必須晚於開始時間");
              setError(undefined);
              save.mutate({ id: session.id, startTime, endTime, location: location.trim() });
            }}
          >
            <DialogHeader>
              <DialogTitle>調整單堂時間</DialogTitle>
              <DialogDescription>
                {formatSlotDate(session.class_date)}。只改這一堂，不影響固定上課時間與其他堂。
              </DialogDescription>
            </DialogHeader>
            <div className="my-4 grid grid-cols-2 gap-3">
              <div className="min-w-0">
                <Label htmlFor="session-start">開始時間</Label>
                <Input
                  id="session-start"
                  className="mt-1.5 block w-full min-w-0 max-w-full appearance-none"
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                />
              </div>
              <div className="min-w-0">
                <Label htmlFor="session-end">結束時間</Label>
                <Input
                  id="session-end"
                  className="mt-1.5 block w-full min-w-0 max-w-full appearance-none"
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                />
              </div>
              <div className="col-span-2">
                <Label htmlFor="session-location">地點（選填）</Label>
                <Input
                  id="session-location"
                  className="mt-1.5"
                  value={location}
                  maxLength={100}
                  onChange={(e) => setLocation(e.target.value)}
                />
                <FieldError message={error} />
              </div>
            </div>
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>
                返回
              </Button>
              <Button type="submit" disabled={save.isPending}>
                {save.isPending ? "儲存中…" : "儲存"}
              </Button>
            </DialogFooter>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/** Class rows with roll call and single-class changes; every action is checked again on the server. */
export function SessionTable({
  sessions,
  allowDelete = false,
}: {
  sessions: AdminSession[];
  /** Only the student page's monthly table offers delete; the roll-call page does not. */
  allowDelete?: boolean;
}) {
  const [dialog, setDialog] = useState<NoteDialogConfig | null>(null);
  const [rescheduling, setRescheduling] = useState<AdminSession | null>(null);
  const close = () => setDialog(null);
  const mark = useAction(markClassAttendance, "已登記點名", close);
  const cancel = useAction(cancelClassSession, "已取消這堂課", close);
  const restore = useAction(restoreClassSession, "已恢復為排課", close);
  const remove = useAction(deleteClassSession, "已刪除這堂課", close);
  const today = todayInTaipei();
  const showStudent = sessions.some((session) => session.student);

  return (
    <>
      <TableCard>
        <Table>
          <TableHeader>
            <TableRow>
              {showStudent ? <TableHead>學生</TableHead> : null}
              <TableHead>日期</TableHead>
              <TableHead>時間／地點</TableHead>
              <TableHead>狀態</TableHead>
              <TableHead>備註</TableHead>
              <TableHead className="text-right">操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sessions.map((session) => {
              const label =
                `${session.student?.name ?? ""} ${formatSlotDate(session.class_date)}`.trim();
              const open = session.status === "scheduled" || isLeave(session.status);
              const due = session.class_date <= today;
              return (
                <TableRow key={session.id}>
                  {showStudent ? (
                    <TableCell className="font-medium whitespace-nowrap">
                      {session.student?.name ?? "—"}
                    </TableCell>
                  ) : null}
                  <TableCell className="whitespace-nowrap">
                    {formatSlotDate(session.class_date)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <p>
                      {hm(session.start_time)}–{hm(session.end_time)}
                    </p>
                    <p className="text-xs text-muted-foreground">{session.location ?? ""}</p>
                  </TableCell>
                  <TableCell>
                    <Pill tone={STATUS_TONE[session.status]}>
                      {SESSION_STATUS_LABEL[session.status]}
                    </Pill>
                  </TableCell>
                  <TableCell className="min-w-32 text-sm text-muted-foreground">
                    {session.leave_reason ? <p>請假原因：{session.leave_reason}</p> : null}
                    {session.attendance_note ? <p>老師：{session.attendance_note}</p> : null}
                    {!session.leave_reason && !session.attendance_note ? "—" : null}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap justify-end gap-2">
                      {due && (session.status === "scheduled" || session.status === "absent") ? (
                        <Button
                          size="sm"
                          onClick={() =>
                            setDialog({
                              title: "登記到課？",
                              description: `${label}。到課會扣 1 堂，並寫入堂數異動紀錄。`,
                              confirmLabel: "到課，扣 1 堂",
                              onConfirm: (note) =>
                                mark.mutate({ id: session.id, status: "attended", note }),
                            })
                          }
                        >
                          到課
                        </Button>
                      ) : null}
                      {due && session.status === "scheduled" ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setDialog({
                              title: "登記未到？",
                              description: `${label}。未到只留紀錄，不扣堂。`,
                              confirmLabel: "登記未到",
                              onConfirm: (note) =>
                                mark.mutate({ id: session.id, status: "absent", note }),
                            })
                          }
                        >
                          未到
                        </Button>
                      ) : null}
                      {open ? (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setRescheduling(session)}
                          >
                            調整時間
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              setDialog({
                                title: "取消這堂課？",
                                description: `${label}。適用於國定假日或教室停課，取消的課不扣堂。`,
                                confirmLabel: "取消這堂課",
                                noteLabel: "取消原因",
                                destructive: true,
                                onConfirm: (note) => cancel.mutate({ id: session.id, note }),
                              })
                            }
                          >
                            取消
                          </Button>
                        </>
                      ) : null}
                      {session.status === "cancelled" ||
                      session.status === "absent" ||
                      isLeave(session.status) ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setDialog({
                              title: "恢復為排課？",
                              description: `${label} 會回到「已排課」，原本的請假或取消註記會清除。`,
                              confirmLabel: "恢復為排課",
                              hideNote: true,
                              onConfirm: () => restore.mutate({ id: session.id }),
                            })
                          }
                        >
                          恢復
                        </Button>
                      ) : null}
                      {allowDelete ? (
                        <Button
                          size="sm"
                          variant="outline"
                          className="text-destructive"
                          onClick={() =>
                            setDialog({
                              title: "刪除這堂課？",
                              description: `${label}。這堂課會整個刪除，無法復原。若已有待審核或已核准的補課預約，會一起取消；若這堂已到課或已補課完成，扣掉的堂數會還回。`,
                              confirmLabel: "刪除這堂課",
                              noteLabel: "刪除原因",
                              destructive: true,
                              onConfirm: (note) => remove.mutate({ id: session.id, note }),
                            })
                          }
                        >
                          刪除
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
      <NoteDialog
        config={dialog}
        pending={mark.isPending || cancel.isPending || restore.isPending || remove.isPending}
        onClose={close}
      />
      <RescheduleDialog session={rescheduling} onClose={() => setRescheduling(null)} />
    </>
  );
}

export function MonthSessions({ studentId, plan }: { studentId: string; plan: BillingPlan }) {
  const [month, setMonth] = useState(currentMonthInTaipei);
  const sessions = useQuery(sessionsQuery(studentId, month));
  const queryClient = useQueryClient();
  const isCurrent = month === currentMonthInTaipei();
  // The period shown and regenerated: the one current today, or the one the viewed month's first day falls in.
  const periodDay = isCurrent ? todayInTaipei() : monthBounds(month).first;
  const period = periodBounds(plan, periodDay);
  const generateCall = useServerFn(generateSessions);
  const generate = useMutation({
    mutationFn: async () => {
      const result = await generateCall({ data: { studentId, day: periodDay } });
      if (!result.ok) throw new Error(result.error);
      return result;
    },
    onSuccess: async ({ added, removed }) => {
      if (added > 0 || removed > 0)
        toast.success(`已依目前的固定上課時間更新課表：新增 ${added} 堂、移除 ${removed} 堂`);
      else toast.info("課表已經符合目前的固定上課時間，沒有需要變動的課");
      await queryClient.invalidateQueries();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "課表產生失敗"),
  });

  return (
    <section className="space-y-3">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <h2 className="font-display text-xl font-semibold">{isCurrent ? "本月課表" : "課表"}</h2>
        <Button onClick={() => generate.mutate()} disabled={generate.isPending}>
          {generate.isPending ? "產生中…" : isCurrent ? "產生本期課表" : "產生這一期課表"}
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        {plan === "quarterly" ? (isCurrent ? "本季" : "這一季") : isCurrent ? "本期" : "這一期"}：
        {formatSlotDate(period.start)}–{formatSlotDate(period.end)}（{PLAN_CLASSES[plan]}{" "}
        堂）。下方依月份顯示，堂數以期別計算；按鈕會依目前啟用的固定上課時間重新產生這一期，已上課、已請假、已補課、已取消與今天以前的課不會變動，尚未上課且不符合的課會被取代。
      </p>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="icon"
          aria-label="上個月"
          onClick={() => setMonth((value) => shiftMonth(value, -1))}
        >
          <ChevronLeft aria-hidden />
        </Button>
        <p className="min-w-28 text-center font-medium" aria-live="polite">
          {monthLabel(month)}
        </p>
        <Button
          variant="outline"
          size="icon"
          aria-label="下個月"
          onClick={() => setMonth((value) => shiftMonth(value, 1))}
        >
          <ChevronRight aria-hidden />
        </Button>
      </div>
      {sessions.isPending ? (
        <LoadingRows rows={2} />
      ) : sessions.isError ? (
        <ErrorState onRetry={() => void sessions.refetch()} />
      ) : sessions.data.length === 0 ? (
        <EmptyState
          title="這個月還沒有課表"
          hint="設定固定上課時間後，按上方按鈕建立這一期的課。重複按不會重複加課。"
        />
      ) : (
        <SessionTable sessions={sessions.data} allowDelete />
      )}
    </section>
  );
}
