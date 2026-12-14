import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";

// The session lives in the browser, so this gate runs client-side only. It protects pages;
// the data itself is protected by row-level security and server-side role checks.
export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw redirect({ to: "/auth" });
    return {
      user: { id: data.user.id, phone: data.user.phone ?? null, email: data.user.email ?? null },
    };
  },
  component: () => <Outlet />,
});
