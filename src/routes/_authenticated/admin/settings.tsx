import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { createFileRoute } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/admin-shell";
import { ErrorState, FieldError, LoadingRows } from "@/components/states";
import { useAction } from "@/hooks/use-action";
import { diagnoseAuthAdmin, diagnoseAuthCreate, updateSettings } from "@/lib/admin.functions";
import { settingsQuery } from "@/lib/queries";

export const Route = createFileRoute("/_authenticated/admin/settings")({
  component: SettingsPage,
});

const FIELDS = [
  { key: "makeupCompletion", label: "補課完成扣堂數", hint: "老師按下「完成補課」時扣除的堂數。預設 1。" },
  { key: "noShow", label: "補課未到扣堂數", hint: "登記「未到」時扣除的堂數。預設 0（不扣堂，只留紀錄）。" },
  { key: "cancellation", label: "家長取消預約扣堂數", hint: "家長自行取消時扣除的堂數。預設 0（不扣堂，只留紀錄）。" },
] as const;

type Key = (typeof FIELDS)[number]["key"];

function SettingsPage() {
  const settings = useQuery(settingsQuery());
  const [values, setValues] = useState<Record<Key, string>>({ makeupCompletion: "1", noShow: "0", cancellation: "0" });
  const [smsActivationEnabled, setSmsActivationEnabled] = useState(false);
  const [error, setError] = useState<string>();
  const save = useAction(updateSettings, "已儲存規則設定");
  const [diagResult, setDiagResult] = useState<string>();
  const [diagPending, setDiagPending] = useState(false);
  const runDiag = useServerFn(diagnoseAuthAdmin);
  const [diagCreateResult, setDiagCreateResult] = useState<string>();
  const [diagCreatePending, setDiagCreatePending] = useState(false);
  const runDiagCreate = useServerFn(diagnoseAuthCreate);

  useEffect(() => {
    if (!settings.data) return;
    setSmsActivationEnabled(settings.data.parent_sms_activation_enabled);
    setValues({
      makeupCompletion: String(settings.data.makeup_completion_deduction),
      noShow: String(settings.data.no_show_deduction),
      cancellation: String(settings.data.cancellation_deduction),
    });
  }, [settings.data]);

  return (
    <>
      <PageHeader title="規則設定" description="送出申請與核准都不會扣堂；以下規則決定完成、未到與取消時的堂數處理。" />
      {settings.isPending ? (
        <LoadingRows rows={3} />
      ) : settings.isError ? (
        <ErrorState onRetry={() => void settings.refetch()} />
      ) : (
        <form
          noValidate
          className="max-w-xl space-y-5 rounded-2xl border border-border bg-card p-5 shadow-soft"
          onSubmit={(e) => {
            e.preventDefault();
            const parsed = FIELDS.map((f) => values[f.key].trim());
            if (parsed.some((v) => !/^\d+$/.test(v) || Number(v) > 10)) {
              setError("每一項請填 0 到 10 的整數");
              return;
            }
            setError(undefined);
            save.mutate({
              makeupCompletion: Number(values.makeupCompletion),
              noShow: Number(values.noShow),
              cancellation: Number(values.cancellation),
              smsActivationEnabled,
            });
          }}
        >
          {FIELDS.map((field) => (
            <div key={field.key}>
              <Label htmlFor={`setting-${field.key}`}>{field.label}</Label>
              <Input
                id={`setting-${field.key}`}
                className="mt-1.5 max-w-32"
                inputMode="numeric"
                maxLength={2}
                value={values[field.key]}
                onChange={(e) => setValues((prev) => ({ ...prev, [field.key]: e.target.value }))}
              />
              <p className="mt-1 text-xs text-muted-foreground">{field.hint}</p>
            </div>
          ))}
          <section className="space-y-2 rounded-xl border border-border p-4">
            <h2 className="font-semibold">家長首次啟用</h2>
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" className="mt-1 size-4 shrink-0" checked={smsActivationEnabled} onChange={(e) => setSmsActivationEnabled(e.target.checked)} />
              <span>我已設定簡訊供應商並完成收訊測試，開放家長首次啟用</span>
            </label>
            <p className="text-xs leading-relaxed text-muted-foreground">預設關閉。此開關不會替您設定供應商。請先開啟手機驗證（不可自動確認）、設定 OTP 限額及簡訊模板，再開放；已啟用家長仍可用密碼登入。</p>
          </section>
          <section className="space-y-2 rounded-xl border border-dashed border-border p-4">
            <h2 className="font-semibold">診斷工具 v3（暫時，查完會移除）</h2>
            <p className="text-xs leading-relaxed text-muted-foreground">檢查建立家長帳號用的管理金鑰是否有效，以及 0936-861-220 是否已有帳號。不會顯示任何個資。</p>
            <Button
              type="button"
              disabled={diagPending}
              onClick={async () => {
                setDiagPending(true);
                try {
                  const r = await runDiag({ data: {} });
                  setDiagResult(JSON.stringify(r, null, 2));
                } catch (e) {
                  setDiagResult(e instanceof Error ? e.message : String(e));
                } finally {
                  setDiagPending(false);
                }
              }}
            >
              {diagPending ? "檢查中…" : "檢查 Auth 管理連線"}
            </Button>
            {diagResult ? <pre className="overflow-auto rounded-lg bg-muted p-3 text-xs">{diagResult}</pre> : null}
            <p className="text-xs leading-relaxed text-muted-foreground">第二項：建立一個用完即刪的測試 Email 帳號，確認管理金鑰能不能建立帳號、以及 app_metadata 會不會被存下來。測完會立刻刪除，不留資料。</p>
            <Button
              type="button"
              disabled={diagCreatePending}
              onClick={async () => {
                setDiagCreatePending(true);
                try {
                  const r = await runDiagCreate({ data: {} });
                  setDiagCreateResult(JSON.stringify(r, null, 2));
                } catch (e) {
                  setDiagCreateResult(e instanceof Error ? e.message : String(e));
                } finally {
                  setDiagCreatePending(false);
                }
              }}
            >
              {diagCreatePending ? "檢查中…" : "檢查 Auth 建立帳號"}
            </Button>
            {diagCreateResult ? <pre className="overflow-auto rounded-lg bg-muted p-3 text-xs">{diagCreateResult}</pre> : null}
          </section>
          <FieldError message={error} />
          <p className="rounded-lg bg-muted px-4 py-3 text-sm text-muted-foreground">
            規則變更只影響之後的操作，已寫入的堂數異動紀錄不會被改寫。扣堂數超過學生剩餘堂數時，未到與取消最多扣到 0。
          </p>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? "儲存中…" : "儲存設定"}
          </Button>
        </form>
      )}
    </>
  );
}
