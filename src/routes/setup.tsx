import type { ReactNode } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Wordmark } from "@/components/brand";
import { Pill } from "@/components/status-badge";

export const Route = createFileRoute("/setup")({
  head: () => ({
    meta: [
      { title: "初次設定說明｜靈魂所在家長補課管理" },
      {
        name: "description",
        content: "了解家長／學員邀請碼啟用流程、建立第一位管理員與匯入學生資料的設定步驟。",
      },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "初次設定說明｜靈魂所在家長補課管理" },
      {
        property: "og:description",
        content: "了解家長／學員邀請碼啟用流程、建立第一位管理員的設定步驟。",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SetupPage,
});

function Step({ index, title, status, children }: { index: number; title: string; status: ReactNode; children: ReactNode }) {
  return (
    <li className="rounded-2xl border border-border bg-card p-5 shadow-soft">
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-4">
        <span className="flex size-9 items-center justify-center rounded-full bg-primary font-display font-semibold text-primary-foreground">
          {index}
        </span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold">{title}</h2>
            {status}
          </div>
          <div className="mt-2 space-y-2 text-sm leading-relaxed text-muted-foreground [&_li]:ml-5 [&_li]:list-decimal [&_strong]:text-foreground">
            {children}
          </div>
        </div>
      </div>
    </li>
  );
}

function SetupPage() {
  return (
    <div className="min-h-screen bg-background">
      <main className="mx-auto max-w-2xl px-5 pb-16 pt-10">
        <Wordmark subtitle="家長補課管理" />
        <h1 className="mt-8 font-display text-3xl font-semibold">初次設定說明</h1>
        <p className="mt-2 text-muted-foreground">
          系統的資料庫、權限與畫面已經建立，但以下項目需要由教室負責人親自完成後，才能正式啟用。
        </p>

        <ol className="mt-8 space-y-4">
          <Step
            index={1}
            title="帳號首次啟用：老師產生邀請碼"
            status={<Pill tone="muted">不需額外設定</Pill>}
          >
            <p>
              家長／學員第一次登入不需要簡訊驗證，也不需要申請簡訊服務。老師先在後台登記家長／學員的手機號碼，
              再為該家長／學員產生一組<strong>一次性邀請碼（48 小時內有效）</strong>
              ，邀請碼只會在產生時顯示一次，請立即複製並用官方 LINE 傳給家長／學員。
            </p>
            <ol>
              <li>在後台「學生與堂數」新增學生並綁定聯絡手機號碼。</li>
              <li>在學生頁面按「產生邀請碼」，邀請碼只顯示一次，請立即複製。</li>
              <li>用官方 LINE 把邀請碼傳給家長／學員。</li>
              <li>
                家長／學員到登入頁選「首次註冊」，輸入手機號碼、邀請碼並設定密碼（至少 12
                個字元）即可建立帳號；之後用手機號碼＋密碼登入，不再需要邀請碼。
              </li>
            </ol>
            <p>邀請碼遺失或過期時，老師重新產生一組即可，舊的未使用邀請碼會自動失效。</p>
          </Step>

          <Step index={2} title="建立第一位管理員" status={<Pill tone="warning">尚未完成・需由您設定</Pill>}>
            <p>註冊帳號不會自動取得管理權限。第一位管理員需用一組只有您知道的設定碼來認領：</p>
            <ol>
              <li>
                在 Lovable 的 Project Settings → Secrets 新增一個名稱為 <strong>ADMIN_SETUP_CODE</strong> 的密鑰，
                內容請自訂一組至少 12 個字元、不易猜到的英數字。
              </li>
              <li>
                到<Link to="/admin-login" className="mx-1 font-medium text-foreground underline underline-offset-4">老師後台登入</Link>
                頁選「建立帳號」，用老師的電子郵件註冊，並點擊確認信中的連結。
              </li>
              <li>登入後系統會帶您到管理員設定頁，輸入設定碼即可成為管理員。</li>
              <li>完成後設定碼立即失效（系統已有管理員時無法再使用），建議把該密鑰刪除。</li>
            </ol>
          </Step>

          <Step index={3} title="建立學生資料與堂數" status={<Pill tone="muted">管理員登入後進行</Pill>}>
            <p>
              系統目前<strong>沒有任何學生或堂數資料</strong>，也不會預設任何名單。請在後台「學生與堂數」逐一新增學生、
              綁定聯絡手機號碼，並以「增加堂數」登記每位學生目前的堂數。
            </p>
            <p>家長／學員首次用邀請碼註冊並以密碼登入後，只能看到老師明確登記的孩子；同一帳號可綁多位孩子。</p>
          </Step>

          <Step index={4} title="確認扣堂規則並開放補課時段" status={<Pill tone="muted">管理員登入後進行</Pill>}>
            <p>
              預設規則：補課<strong>完成時</strong>扣 1 堂；送出申請與核准都不扣堂；未到與取消預設不扣堂，但都會留下紀錄。
              可在後台「規則設定」調整。
            </p>
          </Step>

          <Step index={5} title="帳號復原與手機回收防護" status={<Pill tone="warning">須由老師人工核對</Pill>}>
            <p>忘記密碼、門號遺失或換號，請透過原本的聯絡方式由管理員人工核對身分；不可只因新持有人拿到手機就接管舊帳號。</p>
            <p>目前不提供自助重設或換號工具。老師可先暫停帳號的資料存取，保留原帳號與紀錄，不要刪除後重新註冊。</p>
            <p>本系統不使用簡訊驗證碼重設密碼；任何密碼復原都必須由老師人工核對身分後處理，不可只憑收到簡訊就放行。</p>
          </Step>

          <Step index={6} title="檢查完成後再發布" status={<Pill tone="muted">最後一步</Pill>}>
            <p>目前網站尚未發布，只有預覽連結可以使用。確認以上步驟與畫面都沒問題後，再由您決定發布時間。</p>
          </Step>
        </ol>

        <p className="mt-8 text-sm text-muted-foreground">
          <Link to="/" className="underline underline-offset-4 hover:text-foreground">
            返回首頁
          </Link>
        </p>
      </main>
    </div>
  );
}
