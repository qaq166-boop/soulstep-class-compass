import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Wordmark } from "@/components/brand";
import { FieldError } from "@/components/states";
import { displayPhone } from "@/lib/format";
import { checkParentActivation, parentActivationStatus } from "@/lib/parent-auth.functions";
import { parentSignIn, parentSignUp, parentAuthError, signInParent, verifyAndSignInParent } from "@/lib/parent-auth";

export const Route = createFileRoute("/auth")({
  validateSearch: (s: Record<string, unknown>): { mode?: string } => typeof s["mode"] === "string" ? { mode: s["mode"] } : {},
  head: () => ({ meta: [
    { title: "家長登入｜靈魂所在" },
    { name: "description", content: "家長以手機號碼與密碼登入；老師預先登記的家長首次啟用需完成手機簡訊驗證。" },
    { property: "og:title", content: "家長登入｜靈魂所在" },
    { property: "og:description", content: "手機與密碼登入，首次啟用須由老師預先登記並完成驗證。" },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const mode = Route.useSearch().mode === "signup" ? "signup" : "signin";
  const queryClient = useQueryClient();
  const checkActivation = useServerFn(checkParentActivation);
  const getStatus = useServerFn(parentActivationStatus);
  const status = useQuery({ queryKey: ["parent-activation-status"], queryFn: () => getStatus(), retry: false });
  const [phoneInput, setPhoneInput] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [phone, setPhone] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [remaining, setRemaining] = useState(0);
  const [showPassword, setShowPassword] = useState(false);
  const [sessionChecked, setSessionChecked] = useState(false);

  useEffect(() => {
    let mounted = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setSessionChecked(true);
      if (data.session) void supabase.rpc("parent_password_session").then(({ data: allowed }) => {
        if (allowed === true) void navigate({ to: "/home", replace: true });
      });
    }).catch(() => { if (mounted) setSessionChecked(true); });
    return () => { mounted = false; };
  }, [navigate]);

  useEffect(() => {
    if (remaining <= 0) return;
    const timer = setTimeout(() => setRemaining((value) => Math.max(0, value - 1)), 1000);
    return () => clearTimeout(timer);
  }, [remaining]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = mode === "signin" ? parentSignIn.safeParse({ phone: phoneInput, password }) : parentSignUp.safeParse({ phone: phoneInput, password, confirmPassword });
    if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? "請檢查輸入內容"); return; }
    setError(undefined); setBusy(true);
    try {
      if (mode === "signin") {
        // Remove any stale SMS-only session and protected cache before switching identity.
        await queryClient.cancelQueries(); queryClient.clear();
        const result = await signInParent(supabase.auth, parsed.data.phone, parsed.data.password);
        if (result.error) { setError(parentAuthError(result.error, "signin")); return; }
        const access = await supabase.rpc("parent_password_session");
        if (access.error || access.data !== true) {
          await supabase.auth.signOut({ scope: "local" });
          setError("帳號尚未啟用或已暫停，請聯絡老師確認綁定資料。"); return;
        }
        setPassword(""); setConfirmPassword(""); toast.success("登入成功");
        await navigate({ to: "/home", replace: true }); return;
      }
      const eligible = await checkActivation({ data: { phone: parsed.data.phone } });
      if (!eligible.ok) { setError(eligible.error); return; }
      const result = await supabase.auth.signUp({ phone: parsed.data.phone, password: parsed.data.password, options: { channel: "sms" } });
      if (result.error) { setError(parentAuthError(result.error, "sms")); return; }
      if (result.data.session) {
        await supabase.auth.signOut({ scope: "local" });
        setError("手機驗證設定不正確，請聯絡老師；不會略過驗證。"); return;
      }
      setPhone(parsed.data.phone); setCode(""); setRemaining(60);
      toast.success("驗證碼已寄出，請查看手機簡訊");
    } catch { setError("目前無法完成操作，請檢查連線或聯絡老師。"); }
    finally { setBusy(false); }
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    if (!phone || !/^\d{6}$/.test(code)) { setError("請輸入 6 位數驗證碼"); return; }
    setBusy(true); setError(undefined);
    try {
      await queryClient.cancelQueries(); queryClient.clear();
      const result = await verifyAndSignInParent(supabase.auth, phone, code, password);
      if (result.error) { setError(parentAuthError(result.error, result.stage)); return; }
      const access = await supabase.rpc("parent_password_session");
      if (access.data !== true) {
        await supabase.auth.signOut({ scope: "local" });
        setError("手機已驗證，但帳號綁定尚未完成，請聯絡老師。"); return;
      }
      setPassword(""); setConfirmPassword(""); setCode("");
      toast.success("帳號已啟用，之後請使用手機號碼與密碼登入");
      await navigate({ to: "/home", replace: true });
    } catch { setError("驗證未完成，請檢查連線後再試。"); }
    finally { setBusy(false); }
  }

  async function resend() {
    if (!phone || remaining > 0 || busy) return;
    setBusy(true); setError(undefined);
    try {
      const eligible = await checkActivation({ data: { phone } });
      if (!eligible.ok) { setError(eligible.error); return; }
      const result = await supabase.auth.resend({ phone, type: "sms" });
      if (result.error) { setError(parentAuthError(result.error, "sms")); return; }
      setCode(""); setRemaining(60); toast.success("驗證碼已重新寄送");
    } catch { setError("無法重新寄送，請檢查連線或聯絡老師。"); }
    finally { setBusy(false); }
  }

  return <div className="min-h-screen bg-background"><main className="mx-auto max-w-md px-5 pb-16 pt-10">
    <Wordmark subtitle="家長補課管理" />
    <div className="mt-8 rounded-2xl border border-border bg-card p-6 shadow-soft">
      <h1 className="font-display text-2xl font-semibold">家長登入</h1>
      {sessionChecked ? <p className="mt-2 text-sm text-muted-foreground">平常以手機號碼與密碼登入，不會每次寄送簡訊。</p> : <p role="status" className="mt-2 text-sm text-muted-foreground">正在確認登入狀態…</p>}
      <Tabs value={mode} className="mt-5" onValueChange={(value) => {
        if (busy) return;
        setPhone(null); setCode(""); setPassword(""); setConfirmPassword(""); setError(undefined);
        void navigate({ to: "/auth", search: { mode: value === "signup" ? "signup" : "signin" }, replace: true });
      }}>
        <TabsList className="grid h-auto w-full grid-cols-2">
          <TabsTrigger value="signin" disabled={busy}>登入</TabsTrigger>
          <TabsTrigger value="signup" disabled={busy} className="whitespace-normal">首次註冊／啟用帳號</TabsTrigger>
        </TabsList>
      </Tabs>
      {mode === "signup" && <div role="status" className="mt-4 rounded-lg bg-brand-soft p-3 text-sm text-brand-ink">
        {status.isPending ? "正在確認手機驗證服務…" : status.data?.enabled === true ? "僅限老師預先登記的家長。首次啟用需完成簡訊驗證；驗證碼以實際簡訊為準。" : "手機驗證服務尚未設定。目前無法首次啟用帳號，請聯絡老師；不會略過驗證。"}
      </div>}
      {phone === null ? <form onSubmit={submit} className="mt-5 space-y-4" noValidate>
        <div><Label htmlFor="phone">手機號碼</Label><Input id="phone" className="mt-1.5 h-12 text-lg" type="tel" inputMode="tel" autoComplete="tel" placeholder="0912 345 678" value={phoneInput} maxLength={30} onChange={(e) => setPhoneInput(e.target.value)} aria-invalid={error ? true : undefined} /></div>
        <div><Label htmlFor="password">{mode === "signup" ? "設定密碼" : "密碼"}</Label><Input id="password" className="mt-1.5 h-12" type={showPassword ? "text" : "password"} autoComplete={mode === "signup" ? "new-password" : "current-password"} value={password} maxLength={72} onChange={(e) => setPassword(e.target.value)} />
          <Button type="button" variant="ghost" size="sm" aria-pressed={showPassword} onClick={() => setShowPassword((value) => !value)}>{showPassword ? "隱藏密碼" : "顯示密碼"}</Button>
          {mode === "signup" && <p className="text-xs text-muted-foreground">12 到 72 個字元，請勿使用容易猜到的密碼。</p>}
        </div>
        {mode === "signup" && <div><Label htmlFor="confirm-password">再次輸入密碼</Label><Input id="confirm-password" className="mt-1.5 h-12" type={showPassword ? "text" : "password"} autoComplete="new-password" value={confirmPassword} maxLength={72} onChange={(e) => setConfirmPassword(e.target.value)} /></div>}
        <FieldError message={error} />
        <Button type="submit" disabled={busy || !sessionChecked} className="h-12 w-full bg-brand text-base text-brand-foreground hover:bg-brand/90">{busy ? "處理中…" : mode === "signin" ? "以手機與密碼登入" : "註冊並寄送驗證碼"}</Button>
        {mode === "signin" && <p className="text-xs leading-relaxed text-muted-foreground">本裝置會保留登入並自動更新。共用裝置請使用完畢後登出；請勿儲存密碼。</p>}
      </form> : <form onSubmit={verify} className="mt-5 space-y-4" noValidate>
        <p className="text-sm text-muted-foreground">驗證碼已寄到 {displayPhone(phone)}，請輸入簡訊中的 6 位數字。驗證碼可能過期，請依實際簡訊說明操作。</p>
        <Label htmlFor="otp">驗證碼</Label><InputOTP id="otp" maxLength={6} value={code} onChange={setCode} inputMode="numeric" autoComplete="one-time-code"><InputOTPGroup>{[0,1,2,3,4,5].map((i) => <InputOTPSlot key={i} index={i} className="size-10 text-lg" />)}</InputOTPGroup></InputOTP>
        <FieldError message={error} />
        <Button type="submit" disabled={busy} className="h-12 w-full bg-brand text-brand-foreground hover:bg-brand/90">{busy ? "驗證中…" : "驗證並啟用帳號"}</Button>
        <Button type="button" variant="outline" className="w-full" disabled={busy || remaining > 0} onClick={() => void resend()}>{remaining > 0 ? `${remaining} 秒後可重新寄送` : "重新寄送驗證碼"}</Button>
        <Button type="button" variant="ghost" className="w-full" disabled={busy} onClick={() => { setPhone(null); setCode(""); setPassword(""); setConfirmPassword(""); setError(undefined); }}>返回重新填寫</Button>
      </form>}
      <p className="mt-5 text-sm"><Link to="/parent-recovery" className="underline underline-offset-4">忘記密碼／更換手機號碼</Link></p>
    </div>
    <p className="mt-6 text-center text-sm text-muted-foreground">我是老師：<Link to="/admin-login" className="font-medium text-foreground underline underline-offset-4">前往後台登入</Link></p>
  </main></div>;
}
