import { createFileRoute, Link } from "@tanstack/react-router";
import { Wordmark } from "@/components/brand";

export const Route = createFileRoute("/parent-recovery")({
  head: () => ({ meta: [
    { title: "帳號復原｜靈魂所在" },
    { name: "description", content: "忘記密碼或更換手機時，請由老師人工核對身分，不以簡訊直接接管帳號。" },
    { property: "og:title", content: "帳號復原｜靈魂所在" },
    { property: "og:description", content: "由老師人工核對身分，保護家長／學員與孩子的資料。" },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" },
  ] }),
  component: RecoveryPage,
});
function RecoveryPage() {
  return <main className="mx-auto min-h-screen max-w-xl px-5 py-10">
    <Wordmark subtitle="家長補課管理" />
    <section className="mt-8 space-y-5 rounded-2xl border border-border bg-card p-6 shadow-soft">
      <h1 className="font-display text-2xl font-semibold">忘記密碼／更換手機號碼</h1>
      <p className="leading-relaxed">請直接聯絡教室老師，由管理員人工核對您的身分及原有孩子綁定。請勿把密碼、驗證碼或證件貼到聊天或交給其他人。</p>
      <ol className="list-decimal space-y-3 pl-5 text-sm leading-relaxed">
        <li>透過您原本與教室聯絡的方式提出需求；老師會核對原有聯絡人及學生資料，不只核對是否能收到簡訊。</li>
        <li>若門號已停用、遺失或可能被他人使用，請老師先暫停帳號資料存取。</li>
        <li>身分確認後，再由老師安排安全的復原或換號處理；不得自動轉移另一家庭資料。</li>
      </ol>
      <p className="rounded-lg bg-brand-soft p-4 text-sm text-brand-ink">目前不提供自助密碼重設、線上換號或只憑簡訊登入的復原方式。管理員的線上復原／換號工具尚未開放，請勿刪除原帳號再重新註冊。</p>
      <p className="text-sm text-muted-foreground">手機門號可能被回收；收到驗證碼不代表就是原帳號持有人。因此，已啟用帳號不能只靠 SMS 改密碼或換號。</p>
      <Link to="/auth" className="inline-block font-medium underline underline-offset-4">返回家長／學員登入</Link>
    </section>
  </main>;
}
