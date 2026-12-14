import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { Label } from "@/components/ui/label";
import { Wordmark } from "@/components/brand";
import { FieldError } from "@/components/states";
import { displayPhone, normalizeTaiwanMobile } from "@/lib/format";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "家長登入｜靈魂所在" },
      { name: "description", content: "以手機號碼與簡訊驗證碼登入靈魂所在家長補課管理系統。" },
      { property: "og:title", content: "家長登入｜靈魂所在" },
      { property: "og:description", content: "以手機號碼與簡訊驗證碼登入。" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthPage,
});

function smsErrorMessage(message: string): string {
  const text = message.toLowerCase();
  if (text.includes("provider") || text.includes("sms") || text.includes("phone signups") || text.includes("unsupported")) {
    return "簡訊驗證服務尚未設定完成，目前無法寄送驗證碼。請聯絡教室，或參考「初次設定說明」。";
  }
  if (text.includes("rate") || text.includes("seconds")) return "操作太頻繁，請稍候一分鐘再試。";
  return "驗證碼寄送失敗，請稍後再試。";
}

function AuthPage() {
  const navigate = useNavigate();
  const [phoneInput, setPhoneInput] = useState("");
  const [phone, setPhone] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => {
      if (data.session) void navigate({ to: "/home", replace: true });
    });
  }, [navigate]);

  async function sendCode(e: React.FormEvent) {
    e.preventDefault();
    const normalized = normalizeTaiwanMobile(phoneInput);
    if (!normalized) {
      setError("請輸入正確的手機號碼（09 開頭共 10 碼）");
      return;
    }
    setError(undefined);
    setBusy(true);
    const { error: sendError } = await supabase.auth.signInWithOtp({ phone: `+${normalized}` });
    setBusy(false);
    if (sendError) {
      setError(smsErrorMessage(sendError.message));
      return;
    }
    setPhone(normalized);
    setCode("");
    toast.success("驗證碼已寄出，請查看手機簡訊");
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    if (!phone) return;
    if (!/^\d{6}$/.test(code)) {
      setError("請輸入 6 位數驗證碼");
      return;
    }
    setError(undefined);
    setBusy(true);
    const { error: verifyError } = await supabase.auth.verifyOtp({ phone: `+${phone}`, token: code, type: "sms" });
    setBusy(false);
    if (verifyError) {
      setError("驗證碼不正確或已過期，請重新輸入或重新寄送。");
      return;
    }
    toast.success("登入成功");
    await navigate({ to: "/home", replace: true });
  }

  return (
    <div className="min-h-screen bg-background">
      <main className="mx-auto max-w-md px-5 pb-16 pt-10">
        <Wordmark subtitle="家長補課管理" />
        <div className="mt-8 rounded-2xl border border-border bg-card p-6 shadow-soft">
          <h1 className="font-display text-2xl font-semibold">家長登入</h1>
          {phone === null ? (
            <form onSubmit={sendCode} className="mt-5 space-y-4" noValidate>
              <p className="text-sm text-muted-foreground">請輸入您留給教室的手機號碼，我們會寄送簡訊驗證碼。</p>
              <div>
                <Label htmlFor="phone">手機號碼</Label>
                <Input
                  id="phone"
                  className="mt-1.5 h-12 text-lg"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="0912 345 678"
                  value={phoneInput}
                  maxLength={20}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  aria-invalid={error ? true : undefined}
                />
                <FieldError message={error} />
              </div>
              <Button type="submit" disabled={busy} className="h-12 w-full bg-brand text-base text-brand-foreground hover:bg-brand/90">
                {busy ? "寄送中…" : "寄送驗證碼"}
              </Button>
            </form>
          ) : (
            <form onSubmit={verify} className="mt-5 space-y-4" noValidate>
              <p className="text-sm text-muted-foreground">驗證碼已寄到 {displayPhone(phone)}，請輸入簡訊中的 6 位數字。</p>
              <div>
                <Label htmlFor="otp">驗證碼</Label>
                <div className="mt-1.5">
                  <InputOTP id="otp" maxLength={6} value={code} onChange={setCode} inputMode="numeric" autoComplete="one-time-code">
                    <InputOTPGroup>
                      {[0, 1, 2, 3, 4, 5].map((i) => (
                        <InputOTPSlot key={i} index={i} className="size-11 text-lg" />
                      ))}
                    </InputOTPGroup>
                  </InputOTP>
                </div>
                <FieldError message={error} />
              </div>
              <Button type="submit" disabled={busy} className="h-12 w-full bg-brand text-base text-brand-foreground hover:bg-brand/90">
                {busy ? "驗證中…" : "登入"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="w-full"
                disabled={busy}
                onClick={() => {
                  setPhone(null);
                  setError(undefined);
                }}
              >
                更換手機號碼或重新寄送
              </Button>
            </form>
          )}
        </div>
        <p className="mt-6 text-center text-sm text-muted-foreground">
          我是老師：
          <Link to="/admin-login" className="font-medium text-foreground underline underline-offset-4">
            前往後台登入
          </Link>
        </p>
      </main>
    </div>
  );
}
