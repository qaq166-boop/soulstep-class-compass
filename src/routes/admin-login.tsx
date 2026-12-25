import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Wordmark } from "@/components/brand";
import { FieldError } from "@/components/states";

export const Route = createFileRoute("/admin-login")({
  head: () => ({
    meta: [
      { title: "老師後台登入｜靈魂所在" },
      { name: "description", content: "靈魂所在補課管理系統的老師管理後台登入。" },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "老師後台登入｜靈魂所在" },
      { property: "og:description", content: "老師管理後台登入。" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminLoginPage,
});

const credentials = z.object({
  email: z.string().trim().email("請輸入正確的電子郵件").max(255),
  password: z.string().min(8, "密碼至少 8 個字元").max(72, "密碼最多 72 個字元"),
});

function AdminLoginPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<{ email?: string; password?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);
  const [confirmSent, setConfirmSent] = useState(false);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => {
      if (data.session) void navigate({ to: "/admin", replace: true });
    });
  }, [navigate]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = credentials.safeParse({ email, password });
    if (!parsed.success) {
      const next: { email?: string; password?: string } = {};
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === "email") next.email = issue.message;
        if (issue.path[0] === "password") next.password = issue.message;
      }
      setErrors(next);
      return;
    }
    setErrors({});
    setBusy(true);
    if (mode === "signin") {
      const { error } = await supabase.auth.signInWithPassword(parsed.data);
      setBusy(false);
      if (error) {
        setErrors({
          form: error.message.toLowerCase().includes("confirm")
            ? "這個帳號尚未完成信箱驗證，請先點擊確認信中的連結。"
            : "電子郵件或密碼不正確。",
        });
        return;
      }
      toast.success("登入成功");
      await navigate({ to: "/admin", replace: true });
      return;
    }
    const { data, error } = await supabase.auth.signUp({
      ...parsed.data,
      options: { emailRedirectTo: `${window.location.origin}/admin-login` },
    });
    setBusy(false);
    if (error) {
      setErrors({ form: "註冊失敗，請確認資料後再試，或改用登入。" });
      return;
    }
    if (data.session) {
      await navigate({ to: "/admin", replace: true });
      return;
    }
    setConfirmSent(true);
  }

  return (
    <div className="min-h-screen bg-background">
      <main className="mx-auto max-w-md px-5 pb-16 pt-10">
        <Wordmark subtitle="老師管理後台" />
        <div className="mt-8 rounded-2xl border border-border bg-card p-6 shadow-soft">
          <h1 className="font-display text-2xl font-semibold">老師後台登入</h1>
          {confirmSent ? (
            <div className="mt-5 space-y-4">
              <p className="rounded-lg bg-success px-4 py-3 text-sm text-success-ink">
                確認信已寄到 {email}。請點擊信中的連結完成驗證，再回到這裡登入。
              </p>
              <Button
                variant="outline"
                className="w-full"
                onClick={() => {
                  setConfirmSent(false);
                  setMode("signin");
                }}
              >
                返回登入
              </Button>
            </div>
          ) : (
            <form onSubmit={submit} className="mt-5 space-y-4" noValidate>
              <Tabs
                value={mode}
                onValueChange={(v) => setMode(v === "signup" ? "signup" : "signin")}
              >
                <TabsList className="grid w-full grid-cols-2">
                  <TabsTrigger value="signin">登入</TabsTrigger>
                  <TabsTrigger value="signup">建立帳號</TabsTrigger>
                </TabsList>
              </Tabs>
              {mode === "signup" ? (
                <p className="text-sm text-muted-foreground">
                  建立帳號後不會自動取得管理權限，需依「初次設定說明」完成管理員設定。
                </p>
              ) : null}
              <div>
                <Label htmlFor="email">電子郵件</Label>
                <Input
                  id="email"
                  name="email"
                  className="mt-1.5 h-11"
                  type="email"
                  autoComplete="email"
                  value={email}
                  maxLength={255}
                  onChange={(e) => setEmail(e.target.value)}
                  aria-invalid={errors.email ? true : undefined}
                />
                <FieldError message={errors.email} />
              </div>
              <div>
                <Label htmlFor="password">密碼</Label>
                <Input
                  id="password"
                  name="password"
                  className="mt-1.5 h-11"
                  type="password"
                  autoComplete={mode === "signin" ? "current-password" : "new-password"}
                  value={password}
                  maxLength={72}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-invalid={errors.password ? true : undefined}
                />
                <FieldError message={errors.password} />
              </div>
              <FieldError message={errors.form} />
              <Button type="submit" disabled={busy} className="h-11 w-full">
                {busy ? "處理中…" : mode === "signin" ? "登入" : "建立帳號"}
              </Button>
            </form>
          )}
        </div>
        <p className="mt-6 flex justify-center gap-5 text-sm text-muted-foreground">
          <Link to="/auth" className="underline underline-offset-4 hover:text-foreground">
            家長／學員登入
          </Link>
          <Link to="/setup" className="underline underline-offset-4 hover:text-foreground">
            初次設定說明
          </Link>
        </p>
      </main>
    </div>
  );
}
