import { fireEvent, render, screen } from "@testing-library/react";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { describe, expect, it, vi } from "vitest";
import { ChangePasswordCard } from "@/components/change-password-card";

const authMocks = vi.hoisted(() => ({
  getUser: vi.fn().mockResolvedValue({ data: { user: { phone: "+886912345678" } }, error: null }),
  signInWithPassword: vi.fn().mockResolvedValue({ error: null }),
  updateUser: vi.fn().mockResolvedValue({ error: null }),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: authMocks },
}));

async function renderCard() {
  const rootRoute = createRootRoute();
  const cardRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: ChangePasswordCard,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([cardRoute]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  await router.load();
  render(<RouterProvider router={router} />);
}

function fillForm(current: string, next: string, confirm: string) {
  fireEvent.change(screen.getByLabelText("目前密碼"), { target: { value: current } });
  fireEvent.change(screen.getByLabelText("新密碼"), { target: { value: next } });
  fireEvent.change(screen.getByLabelText("再次輸入新密碼"), { target: { value: confirm } });
}

describe("變更密碼卡片", () => {
  it("顯示三個密碼欄位與說明", async () => {
    await renderCard();
    expect(screen.getByLabelText("目前密碼")).toBeInTheDocument();
    expect(screen.getByLabelText("新密碼")).toBeInTheDocument();
    expect(screen.getByLabelText("再次輸入新密碼")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "變更密碼" })).toBeInTheDocument();
  });

  it("兩次新密碼不一致時顯示錯誤且不呼叫更新", async () => {
    await renderCard();
    fillForm("old-password-1", "new-password-12", "different-password");
    fireEvent.click(screen.getByRole("button", { name: "變更密碼" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("兩次輸入的密碼不一致");
    expect(authMocks.updateUser).not.toHaveBeenCalled();
  });

  it("資料庫防護擋下時顯示請聯絡老師", async () => {
    authMocks.updateUser.mockResolvedValueOnce({
      error: { message: "密碼復原須由管理員人工核對身分，請聯絡老師" },
    });
    await renderCard();
    fillForm("old-password-1", "new-password-12", "new-password-12");
    fireEvent.click(screen.getByRole("button", { name: "變更密碼" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("請聯絡老師協助更換密碼");
  });

  it("成功時顯示成功訊息並清空欄位", async () => {
    await renderCard();
    fillForm("old-password-1", "new-password-12", "new-password-12");
    fireEvent.click(screen.getByRole("button", { name: "變更密碼" }));
    expect(await screen.findByRole("status")).toHaveTextContent("密碼已變更");
    expect(authMocks.updateUser).toHaveBeenCalledWith({ password: "new-password-12" });
    expect((screen.getByLabelText("目前密碼") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("新密碼") as HTMLInputElement).value).toBe("");
  });
});
