import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Wordmark } from "@/components/brand";
import { useSignOut } from "@/hooks/use-sign-out";

const linkClass =
  "shrink-0 rounded-full px-4 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground";
const activeClass =
  "bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground";

export function AdminShell({ children }: { children: ReactNode }) {
  const signOut = useSignOut();
  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur-sm">
        <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3">
          <Wordmark subtitle="老師管理後台" />
          <Button variant="ghost" size="sm" onClick={() => void signOut()}>
            <LogOut aria-hidden />
            登出
          </Button>
        </div>
        <nav
          aria-label="後台功能"
          className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 pb-3"
        >
          <Link
            to="/admin"
            activeOptions={{ exact: true }}
            className={linkClass}
            activeProps={{ className: activeClass }}
          >
            總覽
          </Link>
          <Link to="/admin/bookings" className={linkClass} activeProps={{ className: activeClass }}>
            預約審核
          </Link>
          <Link to="/admin/classes" className={linkClass} activeProps={{ className: activeClass }}>
            課表點名
          </Link>
          <Link to="/admin/students" className={linkClass} activeProps={{ className: activeClass }}>
            學生與堂數
          </Link>
          <Link to="/admin/slots" className={linkClass} activeProps={{ className: activeClass }}>
            補課時段
          </Link>
          <Link to="/admin/practice" className={linkClass} activeProps={{ className: activeClass }}>
            練習時段
          </Link>
          <Link to="/admin/settings" className={linkClass} activeProps={{ className: activeClass }}>
            規則設定
          </Link>
        </nav>
      </header>
      <main className="mx-auto max-w-6xl px-4 pb-16 pt-6">{children}</main>
    </div>
  );
}

export function PageHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-6 grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
      <div className="min-w-0">
        <h1 className="font-display text-2xl font-semibold">{title}</h1>
        {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export function TableCard({ children }: { children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-soft">
      {children}
    </div>
  );
}
