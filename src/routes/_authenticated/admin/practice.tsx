import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import type { Database } from "@/integrations/supabase/types";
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
import { PageHeader, TableCard } from "@/components/admin-shell";
import { DateTextInput } from "@/components/date-field";
import { NoteDialog, type NoteDialogConfig } from "@/components/note-dialog";
import { EmptyState, ErrorState, FieldError, LoadingRows } from "@/components/states";
import { SlotStatusBadge } from "@/components/status-badge";
import { useAction } from "@/hooks/use-action";
import { formatSlotDate, hm, isValidDateString, todayInTaipei } from "@/lib/format";
import {
  CLASS_NAMES,
  WEEKDAY_OPTIONS,
  defaultGenerateRange,
  excludeDeletedSlots,
  templateLabel,
} from "@/lib/makeup-slots";
import {
  deletePracticeSlot,
  generatePracticeSlots,
  savePracticeSlot,
  savePracticeSlotTemplate,
  setPracticeSlotTemplateActive,
} from "@/lib/practice.functions";
import { PRACTICE_BOOKING_TYPE_LABEL, practiceSlotDisplayStatus } from "@/lib/practice-slots";
import {
  allPracticeSlotsQuery,
  practiceParticipantsQuery,
  practiceSlotTemplatesQuery,
} from "@/lib/queries";

export const Route = createFileRoute("/_authenticated/admin/practice")({
  component: PracticePage,
});

type PracticeSlotStatus = Database["public"]["Enums"]["practice_slot_status"];
type PracticeTemplate = {
  id: string;
  weekday: number;
  start_time: string;
  end_time: string;
  capacity: number;
  class_name: string | null;
  location: string | null;
  is_active: boolean;
};
type PracticeSlot = {
  id: string;
  slot_date: string;
  start_time: string;
  end_time: string;
  capacity: number;
  booked_count: number;
  location: string | null;
  status: PracticeSlotStatus;
  class_name: string | null;
  template_id: string | null;
  deleted_at: string | null;
};
type Errors = { date?: string; time?: string; capacity?: string };
type TemplateErrors = { time?: string; capacity?: string };

/** "any" in the class picker means the template or slot is open to every class. */
const ANY_CLASS = "any";

function PracticeTemplateDialog({
  open,
  template,
  onClose,
}: {
  open: boolean;
  template: PracticeTemplate | null;
  onClose: () => void;
}) {
  const [weekday, setWeekday] = useState("5");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [capacity, setCapacity] = useState("");
  const [className, setClassName] = useState(ANY_CLASS);
  const [location, setLocation] = useState("");
  const [errors, setErrors] = useState<TemplateErrors>({});
  const save = useAction(
    savePracticeSlotTemplate,
    template ? "已更新每週重複練習範本" : "已建立每週重複練習範本",
    onClose,
  );

  useEffect(() => {
    if (!open) return;
    setWeekday(String(template?.weekday ?? 5));
    setStart(template ? hm(template.start_time) : "");
    setEnd(template ? hm(template.end_time) : "");
    setCapacity(template ? String(template.capacity) : "");
    setClassName(template?.class_name ?? ANY_CLASS);
    setLocation(template?.location ?? "");
    setErrors({});
  }, [open, template]);

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !save.isPending && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            const next: TemplateErrors = {};
            const seats = Number(capacity);
            if (!start || !end) next.time = "請填寫開始與結束時間";
            else if (end <= start) next.time = "結束時間必須晚於開始時間";
            if (!/^\d+$/.test(capacity.trim()) || seats < 1 || seats > 200)
              next.capacity = "名額請填 1 到 200 的整數";
            setErrors(next);
            if (next.time || next.capacity) return;
            save.mutate({
              ...(template ? { id: template.id } : {}),
              weekday: Number(weekday),
              startTime: start,
              endTime: end,
              capacity: seats,
              className:
                className === ANY_CLASS ? null : (className as (typeof CLASS_NAMES)[number]),
              location: location.trim(),
            });
          }}
        >
          <DialogHeader>
            <DialogTitle>{template ? "編輯每週重複練習範本" : "新增每週重複練習範本"}</DialogTitle>
            <DialogDescription>
              範本會在每週同一天、同一時間產生練習時段；班級留空代表不限班級，任何學生都能預約。練習不扣堂、不限次數，預約後直接確認。
            </DialogDescription>
          </DialogHeader>
          <div className="my-4 space-y-4">
            <div>
              <Label htmlFor="practice-template-weekday">星期幾</Label>
              <Select value={weekday} onValueChange={setWeekday}>
                <SelectTrigger id="practice-template-weekday" className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {WEEKDAY_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={String(option.value)}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="practice-template-start">開始時間</Label>
                <Input
                  id="practice-template-start"
                  className="mt-1.5"
                  type="time"
                  value={start}
                  onChange={(e) => setStart(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="practice-template-end">結束時間</Label>
                <Input
                  id="practice-template-end"
                  className="mt-1.5"
                  type="time"
                  value={end}
                  onChange={(e) => setEnd(e.target.value)}
                />
              </div>
              <div className="col-span-2">
                <FieldError message={errors.time} />
              </div>
            </div>
            <div>
              <Label htmlFor="practice-template-capacity">名額</Label>
              <Input
                id="practice-template-capacity"
                className="mt-1.5"
                inputMode="numeric"
                value={capacity}
                maxLength={3}
                onChange={(e) => setCapacity(e.target.value)}
              />
              <FieldError message={errors.capacity} />
            </div>
            <div>
              <Label htmlFor="practice-template-class">班級</Label>
              <Select value={className} onValueChange={setClassName}>
                <SelectTrigger id="practice-template-class" className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ANY_CLASS}>不限班級</SelectItem>
                  {CLASS_NAMES.map((name) => (
                    <SelectItem key={name} value={name}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="practice-template-location">地點（選填）</Label>
              <Input
                id="practice-template-location"
                className="mt-1.5"
                value={location}
                maxLength={100}
                onChange={(e) => setLocation(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>
              取消
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? "儲存中…" : "儲存"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PracticeSlotDialog({
  open,
  slot,
  onClose,
}: {
  open: boolean;
  slot: PracticeSlot | null;
  onClose: () => void;
}) {
  const [date, setDate] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [capacity, setCapacity] = useState("");
  const [className, setClassName] = useState(ANY_CLASS);
  const [location, setLocation] = useState("");
  const [status, setStatus] = useState<"open" | "cancelled">("open");
  const [errors, setErrors] = useState<Errors>({});
  const save = useAction(savePracticeSlot, slot ? "已更新練習時段" : "已建立練習時段", onClose);

  useEffect(() => {
    if (!open) return;
    setDate(slot?.slot_date ?? "");
    setStart(slot ? hm(slot.start_time) : "");
    setEnd(slot ? hm(slot.end_time) : "");
    setCapacity(slot ? String(slot.capacity) : "");
    setClassName(slot?.class_name ?? ANY_CLASS);
    setLocation(slot?.location ?? "");
    setStatus(slot?.status === "cancelled" ? "cancelled" : "open");
    setErrors({});
  }, [open, slot]);

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !save.isPending && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            const next: Errors = {};
            const seats = Number(capacity);
            if (!date) next.date = "請選擇日期";
            else if (!isValidDateString(date))
              next.date = "日期格式不正確，請用 YYYY-MM-DD（例如 2027-01-15）";
            else if (!slot && date < todayInTaipei()) next.date = "日期不能早於今天";
            if (!start || !end) next.time = "請填寫開始與結束時間";
            else if (end <= start) next.time = "結束時間必須晚於開始時間";
            if (!/^\d+$/.test(capacity.trim()) || seats < 1 || seats > 200)
              next.capacity = "名額請填 1 到 200 的整數";
            else if (slot && seats < slot.booked_count)
              next.capacity = `名額不能少於已預約的 ${slot.booked_count} 人`;
            setErrors(next);
            if (next.date || next.time || next.capacity) return;
            save.mutate({
              ...(slot ? { id: slot.id } : {}),
              slotDate: date,
              startTime: start,
              endTime: end,
              capacity: seats,
              className:
                className === ANY_CLASS ? null : (className as (typeof CLASS_NAMES)[number]),
              location: location.trim(),
              status,
            });
          }}
        >
          <DialogHeader>
            <DialogTitle>{slot ? "編輯練習時段" : "建立練習時段"}</DialogTitle>
            <DialogDescription>
              單次練習時段，不掛在任何範本上。練習不扣堂，家長／學員預約後直接確認。
            </DialogDescription>
          </DialogHeader>
          <div className="my-4 space-y-4">
            <div>
              <Label htmlFor="practice-slot-date">日期</Label>
              <DateTextInput
                id="practice-slot-date"
                className="mt-1.5"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
              <p className="mt-1 text-xs text-muted-foreground">
                直接輸入年-月-日，例如 2027-01-15。
              </p>
              <FieldError message={errors.date} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="practice-slot-start">開始時間</Label>
                <Input
                  id="practice-slot-start"
                  className="mt-1.5"
                  type="time"
                  value={start}
                  onChange={(e) => setStart(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="practice-slot-end">結束時間</Label>
                <Input
                  id="practice-slot-end"
                  className="mt-1.5"
                  type="time"
                  value={end}
                  onChange={(e) => setEnd(e.target.value)}
                />
              </div>
              <div className="col-span-2">
                <FieldError message={errors.time} />
              </div>
            </div>
            <div>
              <Label htmlFor="practice-slot-capacity">名額</Label>
              <Input
                id="practice-slot-capacity"
                className="mt-1.5"
                inputMode="numeric"
                value={capacity}
                maxLength={3}
                onChange={(e) => setCapacity(e.target.value)}
              />
              <FieldError message={errors.capacity} />
            </div>
            <div>
              <Label htmlFor="practice-slot-class">班級</Label>
              <Select value={className} onValueChange={setClassName}>
                <SelectTrigger id="practice-slot-class" className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ANY_CLASS}>不限班級</SelectItem>
                  {CLASS_NAMES.map((name) => (
                    <SelectItem key={name} value={name}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="practice-slot-location">地點（選填）</Label>
              <Input
                id="practice-slot-location"
                className="mt-1.5"
                value={location}
                maxLength={100}
                onChange={(e) => setLocation(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="practice-slot-status">狀態</Label>
              <Select value={status} onValueChange={(v) => setStatus(v as "open" | "cancelled")}>
                <SelectTrigger id="practice-slot-status" className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="open">開放預約</SelectItem>
                  <SelectItem value="cancelled">已取消</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>
              取消
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? "儲存中…" : "儲存"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PracticePage() {
  const slots = useQuery(allPracticeSlotsQuery());
  const templates = useQuery(practiceSlotTemplatesQuery());
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<{ slot: PracticeSlot | null } | null>(null);
  const [templateDialog, setTemplateDialog] = useState<{
    template: PracticeTemplate | null;
  } | null>(null);
  const [genFrom, setGenFrom] = useState(() => defaultGenerateRange(todayInTaipei()).from);
  const [genTo, setGenTo] = useState(() => defaultGenerateRange(todayInTaipei()).to);
  const [genErrors, setGenErrors] = useState<string | null>(null);
  const generateCall = useServerFn(generatePracticeSlots);
  const generate = useMutation({
    mutationFn: async () => {
      const result = await generateCall({ data: { from: genFrom, to: genTo } });
      if (!result.ok) throw new Error(result.error);
      return result;
    },
    onSuccess: async ({ generated }) => {
      if (generated > 0) toast.success(`已產生 ${generated} 個練習時段`);
      else toast.info("這個區間的時段都已經產生過了，沒有新增時段");
      await queryClient.invalidateQueries();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "產生練習時段失敗"),
  });
  const toggleTemplate = useAction(setPracticeSlotTemplateActive, "已更新範本狀態", undefined);
  const [deleteDialog, setDeleteDialog] = useState<NoteDialogConfig | null>(null);
  const deleteSlotCall = useServerFn(deletePracticeSlot);
  const deleteSlot = useMutation({
    mutationFn: async ({ id, note }: { id: string; note: string }) => {
      const result = await deleteSlotCall({ data: { id, note } });
      if (!result.ok) throw new Error(result.error);
      return result;
    },
    onSuccess: async ({ cancelled }) => {
      toast.success(
        cancelled > 0
          ? `已刪除練習時段，已取消 ${cancelled} 筆預約`
          : "已刪除練習時段，沒有需要取消的預約",
      );
      setDeleteDialog(null);
      await queryClient.invalidateQueries();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "刪除練習時段失敗"),
  });
  // Soft-deleted slots are filtered out by the query too; this keeps them out of the list
  // even if a stale cache still holds one.
  const visibleSlots = excludeDeletedSlots(slots.data ?? []);

  const [peopleDate, setPeopleDate] = useState(() => todayInTaipei());
  const peopleDateValid = isValidDateString(peopleDate);
  const participants = useQuery({
    ...practiceParticipantsQuery(peopleDate),
    enabled: peopleDateValid,
  });

  return (
    <>
      <PageHeader
        title="練習時段"
        description="建立與管理家長／學員可以預約的練習時段。練習不扣堂、不限次數，預約後直接確認，不用老師審核。"
        action={
          <Button onClick={() => setDialog({ slot: null })}>
            <Plus aria-hidden />
            建立時段
          </Button>
        }
      />

      <section className="mb-6 space-y-3">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <h2 className="font-display text-xl font-semibold">每週重複練習範本</h2>
          <Button variant="outline" onClick={() => setTemplateDialog({ template: null })}>
            <Plus aria-hidden />
            新增範本
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">
          範本會在每週同一天、同一時間產生練習時段；停用的範本不再產生新時段，已經產生的時段不受影響。範本不能刪除，只能停用。家長／學員也可以固定預約某個範本，每週都來。
        </p>
        <div className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card px-4 py-3 shadow-soft">
          <div>
            <Label htmlFor="practice-gen-from">產生區間（從）</Label>
            <DateTextInput
              id="practice-gen-from"
              className="mt-1.5"
              value={genFrom}
              onChange={(e) => setGenFrom(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="practice-gen-to">產生區間（到）</Label>
            <DateTextInput
              id="practice-gen-to"
              className="mt-1.5"
              value={genTo}
              onChange={(e) => setGenTo(e.target.value)}
            />
          </div>
          <Button
            disabled={generate.isPending}
            onClick={() => {
              if (!isValidDateString(genFrom) || !isValidDateString(genTo)) {
                setGenErrors("日期格式不正確，請用 YYYY-MM-DD");
                return;
              }
              if (genTo < genFrom) {
                setGenErrors("結束日期不可早於開始日期");
                return;
              }
              setGenErrors(null);
              generate.mutate();
            }}
          >
            {generate.isPending ? "產生中…" : "產生練習時段"}
          </Button>
          <p className="w-full text-xs text-muted-foreground">
            預設產生未來 8 週的時段；重複按不會產生重複時段。
          </p>
          {genErrors ? <FieldError message={genErrors} /> : null}
        </div>
        {templates.isPending ? (
          <LoadingRows rows={3} />
        ) : templates.isError ? (
          <ErrorState onRetry={() => void templates.refetch()} />
        ) : templates.data.length === 0 ? (
          <EmptyState
            title="尚未建立每週重複範本"
            hint="新增範本後，按「產生練習時段」就能一次產生未來幾週的時段。"
            action={
              <Button onClick={() => setTemplateDialog({ template: null })}>建立第一個範本</Button>
            }
          />
        ) : (
          <TableCard>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>每週時間</TableHead>
                  <TableHead>名額</TableHead>
                  <TableHead>班級</TableHead>
                  <TableHead>地點</TableHead>
                  <TableHead>狀態</TableHead>
                  <TableHead className="text-right">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {templates.data.map((template: PracticeTemplate) => (
                  <TableRow key={template.id}>
                    <TableCell className="font-medium whitespace-nowrap">
                      {templateLabel(template)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{template.capacity} 人</TableCell>
                    <TableCell className="whitespace-nowrap">
                      {template.class_name ?? "不限班級"}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{template.location ?? "—"}</TableCell>
                    <TableCell>{template.is_active ? "啟用中" : "已停用"}</TableCell>
                    <TableCell className="text-right">
                      <div className="flex flex-wrap justify-end gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setTemplateDialog({ template })}
                        >
                          編輯
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={toggleTemplate.isPending}
                          onClick={() =>
                            toggleTemplate.mutate({
                              id: template.id,
                              isActive: !template.is_active,
                            })
                          }
                        >
                          {template.is_active ? "停用" : "啟用"}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableCard>
        )}
      </section>

      <section className="mb-6 space-y-3">
        <h2 className="font-display text-xl font-semibold">每日練習人員</h2>
        <p className="text-sm text-muted-foreground">
          選擇一天，列出當天所有預約練習的學生：單次預約與固定每週預約都會列出，固定預約取消後就不再出現。
        </p>
        <div className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card px-4 py-3 shadow-soft">
          <div>
            <Label htmlFor="practice-people-date">日期</Label>
            <DateTextInput
              id="practice-people-date"
              className="mt-1.5"
              value={peopleDate}
              onChange={(e) => setPeopleDate(e.target.value)}
            />
          </div>
          {!peopleDateValid ? (
            <FieldError message="日期格式不正確，請用 YYYY-MM-DD（例如 2027-01-15）" />
          ) : null}
        </div>
        {!peopleDateValid ? null : participants.isPending ? (
          <LoadingRows rows={3} />
        ) : participants.isError ? (
          <ErrorState onRetry={() => void participants.refetch()} />
        ) : participants.data.length === 0 ? (
          <EmptyState title="這一天沒有人預約練習" hint="家長／學員預約練習後會出現在這裡。" />
        ) : (
          <TableCard>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>學生</TableHead>
                  <TableHead>班級</TableHead>
                  <TableHead>時間</TableHead>
                  <TableHead>地點</TableHead>
                  <TableHead>種類</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {participants.data.map((person) => (
                  <TableRow key={person.booking_id}>
                    <TableCell className="font-medium whitespace-nowrap">
                      {person.student_name}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{person.class_name ?? "—"}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      {hm(person.start_time)}–{hm(person.end_time)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{person.location ?? "—"}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      {PRACTICE_BOOKING_TYPE_LABEL[person.booking_type]}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableCard>
        )}
      </section>

      {slots.isPending ? (
        <LoadingRows rows={5} />
      ) : slots.isError ? (
        <ErrorState onRetry={() => void slots.refetch()} />
      ) : visibleSlots.length === 0 ? (
        <EmptyState
          title="尚未建立練習時段"
          hint="建立時段或從範本產生時段後，家長／學員就能在「預約練習」看到並預約。"
          action={<Button onClick={() => setDialog({ slot: null })}>建立第一個時段</Button>}
        />
      ) : (
        <TableCard>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>日期</TableHead>
                <TableHead>時間</TableHead>
                <TableHead>地點</TableHead>
                <TableHead>班級</TableHead>
                <TableHead>來源</TableHead>
                <TableHead className="text-right">已預約／名額</TableHead>
                <TableHead>狀態</TableHead>
                <TableHead className="text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibleSlots.map((slot) => (
                <TableRow key={slot.id}>
                  <TableCell className="font-medium whitespace-nowrap">
                    {formatSlotDate(slot.slot_date)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {hm(slot.start_time)}–{hm(slot.end_time)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{slot.location ?? "—"}</TableCell>
                  <TableCell className="whitespace-nowrap">
                    {slot.class_name ?? "不限班級"}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {slot.template_id ? "每週重複" : "單次"}
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    {slot.booked_count}／{slot.capacity}
                  </TableCell>
                  <TableCell>
                    <SlotStatusBadge status={practiceSlotDisplayStatus(slot)} />
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button variant="outline" size="sm" onClick={() => setDialog({ slot })}>
                        編輯
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-destructive"
                        disabled={deleteSlot.isPending}
                        onClick={() =>
                          setDeleteDialog({
                            title: "刪除這個練習時段？",
                            description: `${formatSlotDate(slot.slot_date)} ${hm(slot.start_time)}–${hm(slot.end_time)}${slot.class_name ? `（${slot.class_name}）` : ""}。這個時段的單次預約會一併取消；固定每週預約不受影響，那一天只是不再列出那位學生。如果是每週重複範本產生的時段，只刪除這一個時段，範本還在。`,
                            confirmLabel: "刪除時段",
                            noteLabel: "刪除原因",
                            noteRequired: true,
                            destructive: true,
                            onConfirm: (note) => deleteSlot.mutate({ id: slot.id, note }),
                          })
                        }
                      >
                        刪除
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableCard>
      )}
      <PracticeSlotDialog
        open={dialog !== null}
        slot={dialog?.slot ?? null}
        onClose={() => setDialog(null)}
      />
      <PracticeTemplateDialog
        open={templateDialog !== null}
        template={templateDialog?.template ?? null}
        onClose={() => setTemplateDialog(null)}
      />
      <NoteDialog
        config={deleteDialog}
        pending={deleteSlot.isPending}
        onClose={() => setDeleteDialog(null)}
      />
    </>
  );
}
