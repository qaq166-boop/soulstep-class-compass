import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { FieldError } from "@/components/states";
import { useAction } from "@/hooks/use-action";
import { saveStudent } from "@/lib/admin.functions";
import { PLAN_SUMMARY, type BillingPlan } from "@/lib/class-calendar";

type Editable = { id: string; name: string; class_name: string | null; is_active: boolean; plan: BillingPlan };

export function StudentFormDialog({
  open,
  student,
  onClose,
}: {
  open: boolean;
  student?: Editable | undefined;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [className, setClassName] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [plan, setPlan] = useState<BillingPlan>("monthly");
  const [error, setError] = useState<string>();
  const save = useAction(saveStudent, student ? "已更新學生資料" : "已新增學生", onClose);

  useEffect(() => {
    if (!open) return;
    setName(student?.name ?? "");
    setClassName(student?.class_name ?? "");
    setIsActive(student?.is_active ?? true);
    setPlan(student?.plan ?? "monthly");
    setError(undefined);
  }, [open, student]);

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !save.isPending && onClose()}>
      <DialogContent className="max-w-md">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            const trimmed = name.trim();
            if (trimmed.length === 0) {
              setError("請輸入學生姓名");
              return;
            }
            setError(undefined);
            save.mutate({
              ...(student ? { id: student.id } : {}),
              name: trimmed,
              className: className.trim(),
              isActive,
              plan,
            });
          }}
        >
          <DialogHeader>
            <DialogTitle>{student ? "編輯學生資料" : "新增學生"}</DialogTitle>
            <DialogDescription>
              {student
                ? "堂數請在學生頁面以「登記堂數異動」處理，這裡不會變更堂數。"
                : `新增學生時會自動發放本期的堂數（${PLAN_SUMMARY[plan]}）；之後的調整請在學生頁面以「登記堂數異動」處理。`}
            </DialogDescription>
          </DialogHeader>
          <div className="my-4 space-y-4">
            <div>
              <Label htmlFor="student-name">學生姓名</Label>
              <Input id="student-name" className="mt-1.5" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
              <FieldError message={error} />
            </div>
            <div>
              <Label htmlFor="student-class">班級（選填）</Label>
              <Input id="student-class" className="mt-1.5" value={className} maxLength={60} onChange={(e) => setClassName(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="student-plan">方案</Label>
              <Select value={plan} onValueChange={(value) => setPlan(value as BillingPlan)}>
                <SelectTrigger id="student-plan" className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="monthly">{PLAN_SUMMARY.monthly}</SelectItem>
                  <SelectItem value="quarterly">{PLAN_SUMMARY.quarterly}</SelectItem>
                </SelectContent>
              </Select>
              <p className="mt-1 text-xs text-muted-foreground">
                每期第一天（月費每月 29 號、季費每季首月 29 號，一期到下個月 28 號）剩餘堂數會自動回到方案堂數，沒上完的不累計。
                {student ? "更改方案不會立刻變動剩餘堂數，新的一期開始時才更新。" : "新學生的堂數從 0 開始，本期堂數請在學生頁登記。"}
              </p>
            </div>
            {student ? (
              <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2.5">
                <div>
                  <Label htmlFor="student-active">啟用中</Label>
                  <p className="text-xs text-muted-foreground">停用後家長／學員無法為這位學生預約，紀錄仍會保留。</p>
                </div>
                <Switch id="student-active" checked={isActive} onCheckedChange={setIsActive} />
              </div>
            ) : null}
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
