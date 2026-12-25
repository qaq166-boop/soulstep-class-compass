import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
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
import { TableCard } from "@/components/admin-shell";
import { MonthSessions, ScheduleSettings } from "@/components/class-sessions-admin";
import { NoteDialog, type NoteDialogConfig } from "@/components/note-dialog";
import { StudentBookings } from "@/components/student-bookings-admin";
import { EmptyState, ErrorState, FieldError, LoadingRows } from "@/components/states";
import { Pill } from "@/components/status-badge";
import { StudentFormDialog } from "@/components/student-form-dialog";
import { useAction } from "@/hooks/use-action";
import {
  addParentLink,
  updateParentLink,
  setParentAccess,
  postTransaction,
  removeParentLink,
  reverseTransaction,
  createParentInvitation,
  deleteStudent,
  getStudentDeleteSummary,
  resetParentPassword,
} from "@/lib/admin.functions";
import {
  displayPhone,
  formatDateTime,
  normalizeTaiwanMobile,
  signed,
  TXN_TYPE_LABEL,
} from "@/lib/format";
import { generateTemporaryPassword } from "@/lib/temp-password";
import { linksQuery, parentAccessQuery, studentQuery, transactionsQuery } from "@/lib/queries";
import {
  formatPeriodRange,
  periodBounds,
  PLAN_CLASSES,
  PLAN_SUMMARY,
  type BillingPlan,
} from "@/lib/class-calendar";
import { usePeriodCounts } from "@/hooks/use-period-counts";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/students/$studentId")({
  component: StudentDetailPage,
});

/** 成年學員自己登入時選「本人」。 */
const RELATIONSHIPS: string[] = ["本人", "媽媽", "爸爸", "其他"];

type TxnType = "add" | "regular_deduction" | "manual_adjustment";

const TXN_HELP: Record<TxnType, string> = {
  add: "購買或贈送堂數時使用，填入要增加的堂數。",
  regular_deduction: "學生上了一般課程後扣堂，填入要扣除的堂數。",
  manual_adjustment: "更正錯誤時使用。正數為增加、負數為減少，必須填寫原因。",
};

function TransactionDialog({
  studentId,
  open,
  onClose,
}: {
  studentId: string;
  open: boolean;
  onClose: () => void;
}) {
  const [type, setType] = useState<TxnType>("add");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<{ amount?: string; note?: string }>({});
  const post = useAction(postTransaction, "已登記堂數異動", onClose);

  useEffect(() => {
    if (!open) return;
    setType("add");
    setAmount("");
    setNote("");
    setErrors({});
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !post.isPending && onClose()}>
      <DialogContent className="max-w-md">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            const value = Number(amount);
            const next: { amount?: string; note?: string } = {};
            if (!/^-?\d+$/.test(amount.trim()) || value === 0 || Math.abs(value) > 500) {
              next.amount = "請輸入 1 到 500 之間的整數";
            } else if (type !== "manual_adjustment" && value < 0) {
              next.amount = "請填正數";
            }
            if (type === "manual_adjustment" && note.trim() === "")
              next.note = "人工調整必須填寫原因";
            setErrors(next);
            if (next.amount || next.note) return;
            post.mutate({ studentId, type, amount: value, note: note.trim() });
          }}
        >
          <DialogHeader>
            <DialogTitle>登記堂數異動</DialogTitle>
            <DialogDescription>
              每一筆異動都會永久保留在紀錄中，如有錯誤請用「撤銷」更正。
            </DialogDescription>
          </DialogHeader>
          <div className="my-4 space-y-4">
            <div>
              <Label htmlFor="txn-type">異動類型</Label>
              <Select value={type} onValueChange={(v) => setType(v as TxnType)}>
                <SelectTrigger id="txn-type" className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="add">增加堂數</SelectItem>
                  <SelectItem value="regular_deduction">一般課程扣堂</SelectItem>
                  <SelectItem value="manual_adjustment">人工調整</SelectItem>
                </SelectContent>
              </Select>
              <p className="mt-1 text-xs text-muted-foreground">{TXN_HELP[type]}</p>
            </div>
            <div>
              <Label htmlFor="txn-amount">堂數</Label>
              <Input
                id="txn-amount"
                className="mt-1.5"
                inputMode="numeric"
                value={amount}
                maxLength={5}
                placeholder={type === "manual_adjustment" ? "例如 2 或 -1" : "例如 10"}
                onChange={(e) => setAmount(e.target.value)}
              />
              <FieldError message={errors.amount} />
            </div>
            <div>
              <Label htmlFor="txn-note">
                備註{type === "manual_adjustment" ? "（必填）" : "（選填）"}
              </Label>
              <Textarea
                id="txn-note"
                className="mt-1.5"
                value={note}
                maxLength={300}
                onChange={(e) => setNote(e.target.value)}
              />
              <FieldError message={errors.note} />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={post.isPending}>
              取消
            </Button>
            <Button type="submit" disabled={post.isPending}>
              {post.isPending ? "登記中…" : "確認登記"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type DeleteSummaryCounts = {
  sessions: number;
  bookings: number;
  practiceBookings: number;
  transactions: number;
  schedules: number;
  links: number;
};

/** Permanent delete: lists everything that will go, and requires typing the student's name. */
function DeleteStudentDialog({
  student,
  summary,
  loadError,
  open,
  onClose,
}: {
  student: { id: string; name: string };
  summary: DeleteSummaryCounts | null;
  loadError?: string | undefined;
  open: boolean;
  onClose: () => void;
}) {
  const navigate = Route.useNavigate();
  const [typedName, setTypedName] = useState("");
  const remove = useAction(deleteStudent, "已刪除學生", () => {
    onClose();
    void navigate({ to: "/admin/students" });
  });

  useEffect(() => {
    if (open) setTypedName("");
  }, [open]);

  const confirmed = typedName.trim() === student.name;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !remove.isPending && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>刪除學生？</DialogTitle>
          <DialogDescription>
            將永久刪除「{student.name}
            」的全部資料，無法復原。堂數異動紀錄會保留，但與這位學生的連結會解除；家長／學員帳號本身不會被刪除。
          </DialogDescription>
        </DialogHeader>
        <div className="my-4 space-y-3">
          {loadError ? (
            <p className="text-sm text-destructive">{loadError}</p>
          ) : !summary ? (
            <p className="text-sm text-muted-foreground">正在讀取將刪除的內容…</p>
          ) : (
            <ul className="space-y-1 rounded-lg border border-border bg-muted px-4 py-3 text-sm">
              <li>課堂：{summary.sessions} 堂</li>
              <li>補課預約：{summary.bookings} 筆</li>
              <li>練習預約：{summary.practiceBookings} 筆</li>
              <li>固定上課時間：{summary.schedules} 組</li>
              <li>聯絡手機綁定：{summary.links} 個</li>
              <li>堂數異動紀錄：{summary.transactions} 筆（保留，僅解除連結）</li>
            </ul>
          )}
          <div>
            <Label htmlFor="delete-student-name">請輸入學生姓名「{student.name}」以確認刪除</Label>
            <Input
              id="delete-student-name"
              className="mt-1.5"
              value={typedName}
              maxLength={60}
              placeholder={student.name}
              onChange={(e) => setTypedName(e.target.value)}
            />
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={remove.isPending}>
            返回
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={!confirmed || !summary || remove.isPending}
            onClick={() => remove.mutate({ id: student.id, note: `老師刪除學生：${student.name}` })}
          >
            {remove.isPending ? "刪除中…" : "確認刪除"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Teacher-only password reset for one parent account. The teacher verifies the parent's
 * identity in person first, then generates a temporary password here, confirms the reset,
 * and forwards the password to the parent over the official LINE account. The old password
 * stops working immediately and the account is signed out everywhere. There is no
 * self-service password change for parents, so a later change needs another teacher reset.
 */
function ResetPasswordDialog({ phone, onClose }: { phone: string | null; onClose: () => void }) {
  const [inputPhone, setInputPhone] = useState("");
  const [password, setPassword] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string>();
  const reset = useAction(resetParentPassword, "已重設密碼，請把臨時密碼傳給家長", () =>
    setDone(true),
  );

  useEffect(() => {
    if (phone !== null) {
      setInputPhone(displayPhone(phone));
      setPassword("");
      setDone(false);
      setError(undefined);
    }
  }, [phone]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(password);
      toast.success("已複製臨時密碼");
    } catch {
      toast.error("複製失敗，請長按臨時密碼自行複製");
    }
  };

  return (
    <Dialog open={phone !== null} onOpenChange={(next) => !next && !reset.isPending && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>重設家長／學員密碼</DialogTitle>
          <DialogDescription>
            請先人工核對家長身分（對照原聯絡人與孩子綁定）。重設後舊密碼立即失效，該帳號所有裝置都會登出。
          </DialogDescription>
        </DialogHeader>
        {done ? (
          <div className="my-4 space-y-3">
            <p className="text-sm font-medium">密碼已重設</p>
            <p className="rounded-lg border border-border bg-muted p-3 text-center font-mono text-xl font-bold tracking-widest">
              {password}
            </p>
            <Button type="button" size="sm" variant="outline" onClick={copy}>
              複製臨時密碼
            </Button>
            <p className="text-sm text-muted-foreground">
              請立即複製並用官方 LINE
              傳給家長，家長用這組臨時密碼登入即可；日後如需更換，請老師再重設一次。
            </p>
          </div>
        ) : (
          <div className="my-4 space-y-4">
            <div>
              <Label htmlFor="reset-phone">聯絡手機號碼</Label>
              <Input
                id="reset-phone"
                className="mt-1.5"
                type="tel"
                inputMode="tel"
                placeholder="0912 345 678"
                value={inputPhone}
                maxLength={20}
                onChange={(e) => setInputPhone(e.target.value)}
              />
            </div>
            <div>
              <Label>臨時密碼</Label>
              {password ? (
                <p className="mt-1.5 rounded-lg border border-border bg-muted p-3 text-center font-mono text-xl font-bold tracking-widest">
                  {password}
                </p>
              ) : (
                <p className="mt-1.5 text-sm text-muted-foreground">
                  尚未產生，請按下方按鈕產生一組。
                </p>
              )}
              <div className="mt-2 flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setPassword(generateTemporaryPassword())}
                >
                  產生臨時密碼
                </Button>
                {password ? (
                  <Button type="button" size="sm" variant="outline" onClick={copy}>
                    複製
                  </Button>
                ) : null}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                16 碼英數混合，只在這裡顯示一次；關閉後不會再次顯示。
              </p>
            </div>
            <FieldError message={error} />
          </div>
        )}
        <DialogFooter className="gap-2">
          {done ? (
            <Button type="button" onClick={onClose}>
              完成
            </Button>
          ) : (
            <>
              <Button type="button" variant="outline" onClick={onClose} disabled={reset.isPending}>
                返回
              </Button>
              <Button
                type="button"
                disabled={!password || reset.isPending}
                onClick={() => {
                  if (!normalizeTaiwanMobile(inputPhone)) {
                    setError("請輸入正確的台灣手機號碼");
                    return;
                  }
                  setError(undefined);
                  reset.mutate({ phone: inputPhone, password });
                }}
              >
                {reset.isPending ? "重設中…" : "已核對身分，重設密碼"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ParentLinks({ studentId }: { studentId: string }) {
  const links = useQuery(linksQuery(studentId));
  const access = useQuery(
    parentAccessQuery(
      (links.data ?? []).flatMap((link) => (link.parent_user_id ? [link.parent_user_id] : [])),
    ),
  );
  const [editingLink, setEditingLink] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [relationship, setRelationship] = useState("");
  const [error, setError] = useState<string>();
  const [dialog, setDialog] = useState<NoteDialogConfig | null>(null);
  const [invitationCodes, setInvitationCodes] = useState<Record<string, string>>({});
  const [resetPhone, setResetPhone] = useState<string | null>(null);

  const createInvitationCall = useServerFn(createParentInvitation);

  const invitation = useMutation({
    mutationFn: async ({ linkId, phone }: { linkId: string; phone: string }) => {
      const result = await createInvitationCall({ data: { phone } });
      if (!result.ok) throw new Error(result.error);
      return { linkId, code: result.code };
    },
    onSuccess: ({ linkId, code }) => {
      setInvitationCodes((current) => ({ ...current, [linkId]: code }));
      toast.success("邀請碼已產生");
    },
    onError: (err) => {
      const message = err instanceof Error ? err.message : "邀請碼產生失敗";
      toast.error(message);
    },
  });

  const add = useAction(addParentLink, "已綁定聯絡手機", () => {
    setPhone("");
    setRelationship("");
  });
  const update = useAction(updateParentLink, "已更新聯絡人登記", () => {
    setEditingLink(null);
    setPhone("");
    setRelationship("");
  });
  const suspend = useAction(setParentAccess, "已更新帳號存取狀態", () => setDialog(null));
  const remove = useAction(removeParentLink, "已解除綁定", () => setDialog(null));

  return (
    <section className="space-y-3">
      <h2 className="font-display text-xl font-semibold">聯絡人綁定</h2>
      <p className="text-sm text-muted-foreground">
        請先登記聯絡手機；首次註冊時需輸入老師提供的一次性邀請碼並設定密碼。完成後即可使用手機號碼與密碼登入。同一支手機可登記多位孩子；換號須先人工核對，不能以新號碼接管原帳號。
      </p>

      {links.isPending ? (
        <LoadingRows rows={1} />
      ) : links.isError ? (
        <ErrorState onRetry={() => void links.refetch()} />
      ) : links.data.length === 0 ? (
        <EmptyState
          title="尚未綁定聯絡手機"
          hint="綁定後家長／學員才能在自己的帳號看到這位學生。"
        />
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border bg-card">
          {links.data.map((link) => (
            <li key={link.id} className="px-4 py-3">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                <div className="min-w-0">
                  <p className="font-medium">{displayPhone(link.parent_phone)}</p>
                  <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                    {link.relationship ?? "未填稱謂"}
                    {access.data?.find((row) => row.user_id === link.parent_user_id)?.status ===
                    "suspended" ? (
                      <Pill tone="warning">帳號已暫停</Pill>
                    ) : link.parent_user_id ? (
                      <Pill tone="success">已驗證並關聯帳號</Pill>
                    ) : (
                      <Pill tone="muted">已登記・待首次驗證</Pill>
                    )}
                  </p>
                </div>

                <div className="flex flex-wrap justify-end gap-2">
                  {!link.parent_user_id && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={invitation.isPending}
                      onClick={() =>
                        invitation.mutate({ linkId: link.id, phone: link.parent_phone })
                      }
                    >
                      {invitation.isPending && invitation.variables?.linkId === link.id
                        ? "產生中…"
                        : "產生邀請碼"}
                    </Button>
                  )}

                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setEditingLink(link.id);
                      setPhone(displayPhone(link.parent_phone));
                      setRelationship(link.relationship ?? "");
                      setError(undefined);
                    }}
                  >
                    編輯手機
                  </Button>

                  {link.parent_user_id && (
                    <>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setResetPhone(link.parent_phone)}
                      >
                        重設密碼
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={access.isPending || access.isError}
                        onClick={() => {
                          const suspended =
                            access.data?.find((row) => row.user_id === link.parent_user_id)
                              ?.status === "suspended";
                          setDialog({
                            title: suspended ? "恢復帳號存取？" : "暫停帳號存取？",
                            description: suspended
                              ? "請先人工核對原聯絡人身分；此操作不會更改手機、密碼或孩子綁定。"
                              : "此聯絡人將無法存取所有已綁定孩子。原帳號與紀錄保留，適用於門號遺失或復原調查。",
                            confirmLabel: suspended ? "已核對身分，恢復存取" : "暫停存取",
                            hideNote: true,
                            onConfirm: () =>
                              suspend.mutate({
                                userId: link.parent_user_id!,
                                suspended: !suspended,
                              }),
                          });
                        }}
                      >
                        {access.data?.find((row) => row.user_id === link.parent_user_id)?.status ===
                        "suspended"
                          ? "恢復存取"
                          : "暫停帳號"}
                      </Button>
                    </>
                  )}

                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setDialog({
                        title: "解除綁定？",
                        description: `${displayPhone(link.parent_phone)} 將無法再看到這位學生的資料。`,
                        confirmLabel: "解除綁定",
                        destructive: true,
                        hideNote: true,
                        onConfirm: () => remove.mutate({ id: link.id }),
                      })
                    }
                  >
                    解除
                  </Button>
                </div>
              </div>

              {invitationCodes[link.id] && (
                <div className="mt-3 rounded-lg border border-border bg-muted p-3">
                  <p className="text-sm font-medium">一次性邀請碼（48 小時內有效）</p>
                  <p className="my-2 font-mono text-xl font-bold tracking-widest">
                    {invitationCodes[link.id]}
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(invitationCodes[link.id]!);
                        toast.success("已複製邀請碼");
                      } catch {
                        toast.error("複製失敗，請長按邀請碼自行複製");
                      }
                    }}
                  >
                    複製邀請碼
                  </Button>
                  <p className="mt-2 text-xs text-muted-foreground">
                    邀請碼只會在產生時顯示，請立即複製並透過 LINE
                    傳給家長／學員。重新整理頁面後不會再次顯示。
                  </p>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <form
        noValidate
        className="grid gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          if (!normalizeTaiwanMobile(phone)) {
            setError("請輸入正確的手機號碼（09 開頭共 10 碼）");
            return;
          }
          setError(undefined);
          if (editingLink)
            update.mutate({ id: editingLink, phone, relationship: relationship.trim() });
          else add.mutate({ studentId, phone, relationship: relationship.trim() });
        }}
      >
        <div>
          <Label htmlFor="link-phone">聯絡手機號碼</Label>
          <Input
            id="link-phone"
            className="mt-1.5"
            type="tel"
            inputMode="tel"
            placeholder="0912 345 678"
            value={phone}
            maxLength={20}
            onChange={(e) => setPhone(e.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="link-relationship">稱謂（選填）</Label>
          <Select
            value={relationship === "" ? "none" : relationship}
            onValueChange={(value) => setRelationship(value === "none" ? "" : value)}
          >
            <SelectTrigger id="link-relationship" className="mt-1.5">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">未填</SelectItem>
              {[
                ...RELATIONSHIPS,
                ...(relationship !== "" && !RELATIONSHIPS.includes(relationship)
                  ? [relationship]
                  : []),
              ].map((item) => (
                <SelectItem key={item} value={item}>
                  {item}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex gap-2">
          <Button type="submit" disabled={add.isPending || update.isPending}>
            {add.isPending || update.isPending
              ? "儲存中…"
              : editingLink
                ? "儲存手機登記"
                : "綁定手機"}
          </Button>
          {editingLink && (
            <Button
              type="button"
              variant="ghost"
              disabled={update.isPending}
              onClick={() => {
                setEditingLink(null);
                setPhone("");
                setRelationship("");
              }}
            >
              取消編輯
            </Button>
          )}
        </div>
        <div className="sm:col-span-3">
          <FieldError message={error} />
        </div>
      </form>

      <NoteDialog
        config={dialog}
        pending={remove.isPending || suspend.isPending}
        onClose={() => setDialog(null)}
      />
      <ResetPasswordDialog phone={resetPhone} onClose={() => setResetPhone(null)} />
    </section>
  );
}

/**
 * The student's remaining/used classes for the current billing period, counted from the period's
 * sessions — the same numbers the parent page shows, so the two views agree. Monthly is the single
 * 29th–28th period containing today; quarterly is the whole quarter. The remaining never exceeds the
 * global balance: deductions draw from that ledger, so a student whose balance was never topped up
 * shows 0 remaining even though the plan grants classes this period. While the sessions load a dash
 * is shown; a failed load falls back to the stored global counters. The global balance stays visible
 * below: it is the ledger the 登記堂數異動 feature adjusts, and manual top-ups do not add to the
 * period's sessions.
 */
function TeacherPeriodCounts({
  student,
  bounds,
  onAdjust,
}: {
  student: { id: string; plan: BillingPlan; balance: number; used_classes: number };
  bounds: { start: string; end: string };
  onAdjust: () => void;
}) {
  const { counts, isError } = usePeriodCounts(
    student.id,
    student.plan,
    bounds,
    true,
    student.balance,
  );
  const remaining = isError ? student.balance : (counts?.remaining ?? null);
  const used = isError ? student.used_classes : (counts?.used ?? null);
  return (
    <section className="space-y-2">
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-stretch">
        <div className="rounded-2xl bg-brand-soft px-5 py-4 text-brand-ink">
          <p className="text-sm">剩餘堂數</p>
          <p className="font-display text-5xl font-semibold">{remaining ?? "–"}</p>
          <p className="mt-1 text-xs">
            下一期開始時自動回到 {PLAN_CLASSES[student.plan]} 堂，沒上完的不累計
          </p>
        </div>
        <div className="rounded-2xl bg-muted px-5 py-4">
          <p className="text-sm text-muted-foreground">已使用堂數</p>
          <p className="font-display text-5xl font-semibold">{used ?? "–"}</p>
        </div>
        <Button className="h-auto min-h-12 px-6" onClick={onAdjust}>
          登記堂數異動
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        本期方案 {counts?.total ?? PLAN_CLASSES[student.plan]} 堂，已排課 {counts?.scheduled ?? "–"}{" "}
        堂。
      </p>
      <p className="text-xs text-muted-foreground">
        帳面總餘額 {student.balance} 堂・總已用 {student.used_classes}{" "}
        堂（登記堂數異動調整後的總帳；本期堂數按實際上課計算，不超過帳面總餘額；手動加堂不會算進本期）
      </p>
    </section>
  );
}

function StudentDetailPage() {
  const { studentId } = Route.useParams();
  const student = useQuery(studentQuery(studentId));
  const transactions = useQuery(transactionsQuery(studentId));
  const [editing, setEditing] = useState(false);
  const [posting, setPosting] = useState(false);
  const [dialog, setDialog] = useState<NoteDialogConfig | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteSummary, setDeleteSummary] = useState<DeleteSummaryCounts | null>(null);
  const [deleteError, setDeleteError] = useState<string>();
  const summaryCall = useServerFn(getStudentDeleteSummary);
  const reverse = useAction(reverseTransaction, "已撤銷這筆異動", () => setDialog(null));

  const openDelete = () => {
    setDeleting(true);
    setDeleteSummary(null);
    setDeleteError(undefined);
    void summaryCall({ data: { studentId } }).then((result) => {
      if (result.ok) setDeleteSummary(result.counts);
      else setDeleteError(result.error);
    });
  };

  const back = (
    <Link
      to="/admin/students"
      className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="size-4" aria-hidden />
      返回學生列表
    </Link>
  );

  if (student.isPending || transactions.isPending) {
    return (
      <>
        {back}
        <div className="mt-4">
          <LoadingRows rows={4} />
        </div>
      </>
    );
  }
  if (student.isError || transactions.isError) {
    return (
      <>
        {back}
        <div className="mt-4">
          <ErrorState
            onRetry={() => {
              void student.refetch();
              void transactions.refetch();
            }}
          />
        </div>
      </>
    );
  }
  if (!student.data) {
    return (
      <>
        {back}
        <div className="mt-4">
          <EmptyState title="找不到這位學生" />
        </div>
      </>
    );
  }

  const data = student.data;
  const bounds = periodBounds(data.plan);
  const reversedIds = new Set(
    transactions.data.map((t) => t.reverses_transaction_id).filter((id) => id !== null),
  );

  return (
    <div className="space-y-8">
      <div>
        {back}
        <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
          <div className="min-w-0">
            <h1 className="flex flex-wrap items-center gap-2 font-display text-2xl font-semibold">
              {data.name}
              {data.is_active ? (
                <Pill tone="success">啟用中</Pill>
              ) : (
                <Pill tone="muted">已停用</Pill>
              )}
            </h1>
            <p className="text-sm text-muted-foreground">{data.class_name ?? "尚未設定班級"}</p>
            <p className="mt-1 text-sm">
              {PLAN_SUMMARY[data.plan]}・{data.plan === "quarterly" ? "本季" : "本期"}{" "}
              {formatPeriodRange(bounds.start, bounds.end)}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setEditing(true)}>
              編輯資料
            </Button>
            <Button variant="destructive" onClick={openDelete}>
              刪除學生
            </Button>
          </div>
        </div>
      </div>

      <TeacherPeriodCounts student={data} bounds={bounds} onAdjust={() => setPosting(true)} />

      <ParentLinks studentId={studentId} />

      <ScheduleSettings studentId={studentId} plan={data.plan} />
      <MonthSessions studentId={studentId} plan={data.plan} />
      <StudentBookings studentId={studentId} />

      <section className="space-y-3">
        <h2 className="font-display text-xl font-semibold">堂數異動紀錄</h2>
        {transactions.data.length === 0 ? (
          <EmptyState title="尚無異動紀錄" hint="按「登記堂數異動」登記這位學生目前的堂數。" />
        ) : (
          <TableCard>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>時間</TableHead>
                  <TableHead>類型</TableHead>
                  <TableHead className="text-right">異動</TableHead>
                  <TableHead className="text-right">異動後</TableHead>
                  <TableHead>備註</TableHead>
                  <TableHead className="text-right">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {transactions.data.map((txn) => {
                  const reversed = reversedIds.has(txn.id);
                  return (
                    <TableRow key={txn.id}>
                      <TableCell className="whitespace-nowrap text-muted-foreground">
                        {formatDateTime(txn.created_at)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {TXN_TYPE_LABEL[txn.type]}
                      </TableCell>
                      <TableCell
                        className={cn(
                          "text-right font-semibold",
                          txn.amount > 0
                            ? "text-success-ink"
                            : txn.amount < 0
                              ? "text-danger-ink"
                              : "text-muted-foreground",
                        )}
                      >
                        {signed(txn.amount)}
                      </TableCell>
                      <TableCell className="text-right">{txn.balance_after}</TableCell>
                      <TableCell className="min-w-40 text-muted-foreground">
                        {txn.note ?? "—"}
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        {reversed ? (
                          <Pill tone="muted">已撤銷</Pill>
                        ) : txn.type === "reversal" ||
                          txn.type === "period_renewal" ||
                          txn.amount === 0 ? null : (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              setDialog({
                                title: "撤銷這筆異動？",
                                description: `將新增一筆「撤銷／退回」紀錄（${signed(-txn.amount)} 堂），原紀錄會保留。`,
                                confirmLabel: "確認撤銷",
                                noteLabel: "撤銷原因",
                                noteRequired: true,
                                destructive: true,
                                onConfirm: (note) => reverse.mutate({ id: txn.id, note }),
                              })
                            }
                          >
                            撤銷
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableCard>
        )}
      </section>

      <StudentFormDialog open={editing} student={data} onClose={() => setEditing(false)} />
      <TransactionDialog studentId={studentId} open={posting} onClose={() => setPosting(false)} />
      <DeleteStudentDialog
        student={data}
        summary={deleteSummary}
        loadError={deleteError}
        open={deleting}
        onClose={() => setDeleting(false)}
      />
      <NoteDialog config={dialog} pending={reverse.isPending} onClose={() => setDialog(null)} />
    </div>
  );
}
