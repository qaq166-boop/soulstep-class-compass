import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Plus } from "lucide-react";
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
import { Textarea } from "@/components/ui/textarea";
import { PageHeader, TableCard } from "@/components/admin-shell";
import { DateTextInput } from "@/components/date-field";
import { EmptyState, ErrorState, FieldError, LoadingRows } from "@/components/states";
import { SlotStatusBadge } from "@/components/status-badge";
import { useAction } from "@/hooks/use-action";
import { saveSlot } from "@/lib/admin.functions";
import {
  formatSlotDate,
  hm,
  isValidDateString,
  slotDisplayStatus,
  todayInTaipei,
} from "@/lib/format";
import { allSlotsQuery } from "@/lib/queries";

export const Route = createFileRoute("/_authenticated/admin/slots")({
  component: SlotsPage,
});

type SlotStatus = Database["public"]["Enums"]["slot_status"];
type Slot = {
  id: string;
  slot_date: string;
  start_time: string;
  end_time: string;
  capacity: number;
  booked_count: number;
  location: string | null;
  note: string | null;
  status: SlotStatus;
};
type Errors = { date?: string; time?: string; capacity?: string };

function SlotDialog({
  open,
  slot,
  onClose,
}: {
  open: boolean;
  slot: Slot | null;
  onClose: () => void;
}) {
  const [date, setDate] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [capacity, setCapacity] = useState("");
  const [location, setLocation] = useState("");
  const [note, setNote] = useState("");
  const [status, setStatus] = useState<SlotStatus>("open");
  const [errors, setErrors] = useState<Errors>({});
  const save = useAction(saveSlot, slot ? "已更新補課時段" : "已建立補課時段", onClose);

  useEffect(() => {
    if (!open) return;
    setDate(slot?.slot_date ?? "");
    setStart(slot ? hm(slot.start_time) : "");
    setEnd(slot ? hm(slot.end_time) : "");
    setCapacity(slot ? String(slot.capacity) : "");
    setLocation(slot?.location ?? "");
    setNote(slot?.note ?? "");
    setStatus(slot?.status ?? "open");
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
              location: location.trim(),
              note: note.trim(),
              status,
            });
          }}
        >
          <DialogHeader>
            <DialogTitle>{slot ? "編輯補課時段" : "建立補課時段"}</DialogTitle>
            <DialogDescription>開放預約的時段會顯示給已綁定孩子的家長／學員。</DialogDescription>
          </DialogHeader>
          <div className="my-4 space-y-4">
            <div>
              <Label htmlFor="slot-date">日期</Label>
              <DateTextInput
                id="slot-date"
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
                <Label htmlFor="slot-start">開始時間</Label>
                <Input
                  id="slot-start"
                  className="mt-1.5"
                  type="time"
                  value={start}
                  onChange={(e) => setStart(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="slot-end">結束時間</Label>
                <Input
                  id="slot-end"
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
              <Label htmlFor="slot-capacity">名額</Label>
              <Input
                id="slot-capacity"
                className="mt-1.5"
                inputMode="numeric"
                value={capacity}
                maxLength={3}
                onChange={(e) => setCapacity(e.target.value)}
              />
              <FieldError message={errors.capacity} />
            </div>
            <div>
              <Label htmlFor="slot-location">地點（選填）</Label>
              <Input
                id="slot-location"
                className="mt-1.5"
                value={location}
                maxLength={100}
                onChange={(e) => setLocation(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="slot-note">備註（選填，家長／學員看得到）</Label>
              <Textarea
                id="slot-note"
                className="mt-1.5"
                value={note}
                maxLength={500}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="slot-status">狀態</Label>
              <Select value={status} onValueChange={(v) => setStatus(v as SlotStatus)}>
                <SelectTrigger id="slot-status" className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="open">開放預約</SelectItem>
                  <SelectItem value="closed">停止預約</SelectItem>
                  <SelectItem value="cancelled">已取消</SelectItem>
                </SelectContent>
              </Select>
              {status === "cancelled" ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  取消時段不會自動取消已有的預約，請到「預約審核」逐筆處理。
                </p>
              ) : null}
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

function SlotsPage() {
  const slots = useQuery(allSlotsQuery());
  const [dialog, setDialog] = useState<{ slot: Slot | null } | null>(null);

  return (
    <>
      <PageHeader
        title="補課時段"
        description="建立與管理家長／學員可以預約的補課時段。"
        action={
          <Button onClick={() => setDialog({ slot: null })}>
            <Plus aria-hidden />
            建立時段
          </Button>
        }
      />
      {slots.isPending ? (
        <LoadingRows rows={5} />
      ) : slots.isError ? (
        <ErrorState onRetry={() => void slots.refetch()} />
      ) : slots.data.length === 0 ? (
        <EmptyState
          title="尚未建立補課時段"
          hint="建立時段後，家長／學員就能在「預約補課」看到並送出申請。"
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
                <TableHead className="text-right">已預約／名額</TableHead>
                <TableHead>狀態</TableHead>
                <TableHead>備註</TableHead>
                <TableHead className="text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {slots.data.map((slot) => (
                <TableRow key={slot.id}>
                  <TableCell className="font-medium whitespace-nowrap">
                    {formatSlotDate(slot.slot_date)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {hm(slot.start_time)}–{hm(slot.end_time)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{slot.location ?? "—"}</TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    {slot.booked_count}／{slot.capacity}
                  </TableCell>
                  <TableCell>
                    <SlotStatusBadge status={slotDisplayStatus(slot)} />
                  </TableCell>
                  <TableCell className="min-w-40 text-muted-foreground">
                    {slot.note ?? "—"}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button variant="outline" size="sm" onClick={() => setDialog({ slot })}>
                      編輯
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableCard>
      )}
      <SlotDialog
        open={dialog !== null}
        slot={dialog?.slot ?? null}
        onClose={() => setDialog(null)}
      />
    </>
  );
}
