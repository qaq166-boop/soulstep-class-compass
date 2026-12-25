/**
 * Shown while a navigation is pending instead of leaving the previous page on
 * screen: every admin navigation re-runs the auth gates (getUser, then the
 * has_role check), and with no pending UI the router keeps the old page until
 * both round-trips resolve, so the URL changes while the screen still shows the
 * previous page.
 */
export function DefaultPending() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <p role="status" className="text-sm text-muted-foreground">
        載入中…
      </p>
    </div>
  );
}
