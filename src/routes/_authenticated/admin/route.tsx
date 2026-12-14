import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { AdminShell } from "@/components/admin-shell";
import { supabase } from "@/integrations/supabase/client";

// Keeps non-admins out of the admin pages. Every admin write is checked again on the server.
export const Route = createFileRoute("/_authenticated/admin")({
  beforeLoad: async ({ context }) => {
    const { data } = await supabase.rpc("has_role", { _user_id: context.user.id, _role: "admin" });
    if (data !== true) throw redirect({ to: "/admin-setup" });
  },
  head: () => ({ meta: [{ title: "老師管理後台｜靈魂所在" }, { name: "robots", content: "noindex" }] }),
  component: () => (
    <AdminShell>
      <Outlet />
    </AdminShell>
  ),
});
