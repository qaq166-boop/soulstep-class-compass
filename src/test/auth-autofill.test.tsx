import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider, createMemoryHistory, createRouter } from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { routeTree } from "@/routeTree.gen";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      signInWithPassword: vi.fn(),
      signOut: vi.fn(),
      onAuthStateChange: vi.fn().mockReturnValue({
        data: { subscription: { unsubscribe: vi.fn() } },
      }),
    },
    rpc: vi.fn().mockResolvedValue({ data: null, error: null }),
  },
}));

async function renderAuthPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const router = createRouter({
    routeTree,
    context: { queryClient },
    history: createMemoryHistory({ initialEntries: ["/auth"] }),
  });
  await router.load();
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

/**
 * The parent phone field must never receive the teacher's saved email credential:
 * the browser once filled qaq166@gmail.com into the phone field and it could not be
 * changed. The phone field therefore uses its own field identity (parent-phone) and
 * autocomplete="off", and the password field keeps its own identity (parent-password)
 * so the two login forms on this origin do not share a field.
 */
describe("家長登入表單的自動填入", () => {
  it("手機欄位有自己的欄位名稱，且關閉自動填入", async () => {
    await renderAuthPage();

    const phone = screen.getByLabelText("手機號碼") as HTMLInputElement;
    expect(phone.id).toBe("parent-phone");
    expect(phone.name).toBe("parent-phone");
    expect(phone.getAttribute("autocomplete")).toBe("off");
    expect(phone.type).toBe("tel");

    const form = phone.closest("form");
    expect(form?.getAttribute("autocomplete")).toBe("off");
  });

  it("密碼欄位有自己的欄位名稱，仍允許瀏覽器提供已存的家長密碼", async () => {
    await renderAuthPage();

    const password = screen.getByLabelText("密碼") as HTMLInputElement;
    expect(password.id).toBe("parent-password");
    expect(password.name).toBe("parent-password");
    expect(password.getAttribute("autocomplete")).toBe("current-password");
  });
});
