import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Wordmark } from "@/components/brand";
import { useSignOut } from "@/hooks/use-sign-out";

export function ParentShell({ children, demo = false }: { children: ReactNode; demo?: boolean }) {
  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur-sm">
        <div className="mx-auto grid max-w-2xl grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3">
          <Wordmark subtitle="家長補課管理" />
          {demo ? (
            <Button asChild variant="outline" size="sm">
              <Link to="/">返回首頁</Link>
            </Button>
          ) : (
            <SignOutButton />
          )}
        </div>
      </header>
      <main className="mx-auto max-w-2xl px-4 pb-16 pt-6">{children}</main>
    </div>
  );
}

function SignOutButton() {
  const signOut = useSignOut();
  return (
    <Button variant="ghost" size="sm" onClick={() => void signOut()}>
      <LogOut aria-hidden />
      登出
    </Button>
  );
}
