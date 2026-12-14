import { Link } from "@tanstack/react-router";

export function Wordmark({ subtitle }: { subtitle: string }) {
  return (
    <Link to="/" className="flex min-w-0 flex-col leading-tight">
      <span className="font-display text-lg font-semibold tracking-wide text-foreground">靈魂所在</span>
      <span className="truncate text-xs text-muted-foreground">{subtitle}</span>
    </Link>
  );
}

export function DemoBanner({ children }: { children: React.ReactNode }) {
  return (
    <div className="border-b border-warning-ink/20 bg-warning px-4 py-2 text-center text-sm font-medium text-warning-ink" role="note">
      {children}
    </div>
  );
}
