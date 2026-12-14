import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Wordmark } from "@/components/brand";
import { ErrorState, FieldError, LoadingRows } from "@/components/states";
import { useAction } from "@/hooks/use-action";
import { useSignOut } from "@/hooks/use-sign-out";
import { claimFirstAdmin, getSetupStatus } from "@/lib/admin.functions";

export const Route = createFileRoute("/_authenticated/admin-setup")({
  head: () => ({ meta: [{ title: "管理員設定｜靈魂所在" }, { name: "robots", content: "noindex" }] }),
  component: AdminSetupPage,
});

function AdminSetupPage() {
  const { user } = Route.useRouteContext();
  const navigate = useNavigate();
  const signOut = useSignOut();
  const fetchStatus = useServerFn(getSetupStatus);
  const status = useQuery({ queryKey: ["setup-status"], queryFn: () => fetchStatus() });
  const [code, setCode] = useState("");
  const [error, setError] = useState<string>();
  const claim = useAction(claimFirstAdmin, "已成為管理員", () => void navigate({ to: "/admin", replace: true }));

  return (
    <div className="min-h-screen bg-background">
      <main className="mx-auto max-w-md px-5 pb-16 pt-10">
        <Wordmark subtitle="老師管理後台" />
        <div className="mt-8 rounded-2xl border border-border bg-card p-6 shadow-soft">
          <h1 className="font-display text-2xl font-semibold">管理員設定</h1>
          <p className="mt-1 text-sm text-muted-foreground">目前登入：{user.email ?? user.phone ?? "未知帳號"}</p>
          <div className="mt-5 space-y-4 text-sm leading-relaxed">
            {status.isPending ? (
              <LoadingRows rows={2} />
            ) : status.isError ? (
              <ErrorState onRetry={() => void status.refetch()} />
            ) : status.data.isAdmin ? (
              <>
                <p>這個帳號已經是管理員。</p>
                <Button asChild className="w-full">
                  <Link to="/admin">進入管理後台</Link>
                </Button>
              </>
            ) : status.data.adminExists ? (
              <p className="rounded-lg bg-muted px-4 py-3 text-muted-foreground">
                這個帳號沒有管理權限。系統已經有管理員，如需權限請聯絡教室負責人。
              </p>
            ) : !user.email ? (
              <p className="rounded-lg bg-warning px-4 py-3 text-warning-ink">
                第一位管理員必須使用電子郵件帳號。請登出後，到老師後台登入頁以電子郵件建立帳號。
              </p>
            ) : !status.data.codeConfigured ? (
              <p className="rounded-lg bg-warning px-4 py-3 text-warning-ink">
                尚未設定管理員設定碼。請先在 Lovable 的 Project Settings → Secrets 新增名稱為 ADMIN_SETUP_CODE、長度至少 12
                個字元的密鑰，再重新整理此頁。
              </p>
            ) : (
              <form
                noValidate
                className="space-y-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (code.trim().length < 12) {
                    setError("設定碼至少 12 個字元");
                    return;
                  }
                  setError(undefined);
                  claim.mutate({ code: code.trim() });
                }}
              >
                <p className="text-muted-foreground">系統尚未有管理員。請輸入您在密鑰中設定的管理員設定碼，這個帳號就會成為第一位管理員。</p>
                <div>
                  <Label htmlFor="setup-code">管理員設定碼</Label>
                  <Input
                    id="setup-code"
                    className="mt-1.5 h-11"
                    type="password"
                    autoComplete="off"
                    value={code}
                    maxLength={200}
                    onChange={(e) => setCode(e.target.value)}
                  />
                  <FieldError message={error} />
                </div>
                <Button type="submit" className="h-11 w-full" disabled={claim.isPending}>
                  {claim.isPending ? "設定中…" : "成為管理員"}
                </Button>
              </form>
            )}
          </div>
        </div>
        <div className="mt-6 flex justify-center gap-5 text-sm text-muted-foreground">
          <Link to="/setup" className="underline underline-offset-4 hover:text-foreground">
            初次設定說明
          </Link>
          <button type="button" className="underline underline-offset-4 hover:text-foreground" onClick={() => void signOut()}>
            登出
          </button>
        </div>
      </main>
    </div>
  );
}
