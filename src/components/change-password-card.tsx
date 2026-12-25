import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FieldError } from "@/components/states";
import { changeParentPassword, parentChangePassword } from "@/lib/parent-auth";

/**
 * Parent self-service password change, shown on the parent home page.
 * The parent must know the current password; forgotten passwords still go
 * through the teacher (see /parent-recovery).
 *
 * NOTE: the database guard `guard_parent_auth_identity` currently blocks
 * password changes for confirmed phone accounts, so submitting this form
 * reports the blocked case ("請聯絡老師") until the guard is relaxed by a
 * database migration (Lovable). The form itself is complete and needs no
 * code change once the guard allows it.
 */
export function ChangePasswordCard() {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string>();
  const [success, setSuccess] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = parentChangePassword.safeParse({
      currentPassword,
      newPassword,
      confirmPassword,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "請檢查輸入內容");
      setSuccess(false);
      return;
    }

    setError(undefined);
    setSuccess(false);
    setBusy(true);
    try {
      const result = await changeParentPassword(supabase.auth, {
        currentPassword: parsed.data.currentPassword,
        newPassword: parsed.data.newPassword,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setSuccess(true);
      toast.success("密碼已變更，下次請用新密碼登入");
    } catch {
      setError("目前無法變更密碼，請稍後再試或聯絡老師。");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-labelledby="change-password-heading"
      className="rounded-2xl border border-border bg-card p-6 shadow-soft"
    >
      <h2 id="change-password-heading" className="font-display text-xl font-semibold">
        變更密碼
      </h2>
      <p className="mt-2 text-sm text-muted-foreground">
        需要輸入目前密碼才能變更。忘記目前密碼，請
        <Link
          to="/parent-recovery"
          className="font-medium text-foreground underline underline-offset-4"
        >
          聯絡老師
        </Link>
        協助。
      </p>

      <form onSubmit={submit} className="mt-5 space-y-4" noValidate autoComplete="off">
        <div>
          <Label htmlFor="change-current-password">目前密碼</Label>
          <Input
            id="change-current-password"
            name="change-current-password"
            className="mt-1.5 h-12"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            value={currentPassword}
            maxLength={72}
            onChange={(e) => setCurrentPassword(e.target.value)}
          />
        </div>

        <div>
          <Label htmlFor="change-new-password">新密碼</Label>
          <Input
            id="change-new-password"
            name="change-new-password"
            className="mt-1.5 h-12"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            value={newPassword}
            maxLength={72}
            onChange={(e) => setNewPassword(e.target.value)}
          />
          <p className="mt-1 text-xs text-muted-foreground">
            12 到 72 個字元，請勿使用容易猜到的密碼。
          </p>
        </div>

        <div>
          <Label htmlFor="change-confirm-password">再次輸入新密碼</Label>
          <Input
            id="change-confirm-password"
            name="change-confirm-password"
            className="mt-1.5 h-12"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            value={confirmPassword}
            maxLength={72}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />
        </div>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-pressed={showPassword}
          onClick={() => setShowPassword((value) => !value)}
        >
          {showPassword ? "隱藏密碼" : "顯示密碼"}
        </Button>

        <FieldError message={error} />
        {success ? (
          <p role="status" className="text-sm text-brand-ink">
            密碼已變更，下次請用新密碼登入。
          </p>
        ) : null}

        <Button
          type="submit"
          disabled={busy}
          className="h-12 w-full bg-brand text-base text-brand-foreground hover:bg-brand/90"
        >
          {busy ? "處理中…" : "變更密碼"}
        </Button>
      </form>
    </section>
  );
}
