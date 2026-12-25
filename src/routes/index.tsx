import { createFileRoute, Link } from "@tanstack/react-router";
import { CalendarCheck, ClipboardList, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "靈魂所在｜家長補課管理系統" },
      { name: "description", content: "靈魂所在街舞教室的家長補課管理：查看孩子剩餘堂數、預約補課時段與申請進度。" },
      { property: "og:title", content: "靈魂所在｜家長補課管理系統" },
      { property: "og:description", content: "查看孩子剩餘堂數、預約補課時段與申請進度。" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});

const features = [
  { icon: ClipboardList, title: "堂數一目了然", text: "每位孩子的剩餘堂數、已使用堂數與每一筆異動紀錄。" },
  { icon: CalendarCheck, title: "線上預約補課", text: "查看老師開放的補課時段，送出申請並追蹤審核進度。" },
  { icon: ShieldCheck, title: "只看得到自己的孩子", text: "以手機號碼驗證登入，資料只對已綁定的家長／學員開放。" },
];

function Index() {
  return (
    <div className="min-h-screen bg-background">
      <main className="mx-auto flex max-w-2xl flex-col px-5 pb-16 pt-14 sm:pt-20">
        <p className="text-sm font-medium tracking-[0.3em] text-brand-ink">STREET DANCE STUDIO</p>
        <h1 className="mt-3 font-display text-4xl font-semibold leading-tight sm:text-5xl">靈魂所在</h1>
        <p className="mt-2 text-xl text-foreground">家長補課管理系統</p>
        <p className="mt-4 max-w-md text-base leading-relaxed text-muted-foreground">
          孩子請假沒關係。在這裡查看剩餘堂數、預約補課，老師確認後就能安心來上課。
        </p>

        <div className="mt-8 grid gap-3 sm:grid-cols-2">
          <Button asChild className="h-12 bg-brand text-base text-brand-foreground hover:bg-brand/90">
            <Link to="/auth">家長／學員登入</Link>
          </Button>
          <Button asChild variant="outline" className="h-12 text-base">
            <Link to="/demo">看看示範畫面</Link>
          </Button>
        </div>

        <ul className="mt-12 space-y-4">
          {features.map(({ icon: Icon, title, text }) => (
            <li key={title} className="grid grid-cols-[auto_minmax(0,1fr)] gap-4 rounded-xl border border-border bg-card px-5 py-4 shadow-soft">
              <span className="flex size-10 items-center justify-center rounded-full bg-brand-soft text-brand-ink">
                <Icon className="size-5" aria-hidden />
              </span>
              <div>
                <h2 className="font-semibold">{title}</h2>
                <p className="mt-0.5 text-sm text-muted-foreground">{text}</p>
              </div>
            </li>
          ))}
        </ul>

        <footer className="mt-12 flex flex-wrap gap-x-6 gap-y-2 border-t border-border pt-6 text-sm text-muted-foreground">
          <Link to="/admin-login" className="underline-offset-4 hover:text-foreground hover:underline">
            老師管理後台
          </Link>
          <Link to="/setup" className="underline-offset-4 hover:text-foreground hover:underline">
            初次設定說明
          </Link>
        </footer>
      </main>
    </div>
  );
}
