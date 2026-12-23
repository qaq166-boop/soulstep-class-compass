
import { createMiddleware } from "@tanstack/react-start";
import { supabase } from "./client";

export const serverFunctionAuth = createMiddleware({
  type: "function",
}).client(async ({ next }) => {
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session?.access_token) {
    throw new Error("Unauthorized: No active session");
  }

  return next({
    headers: {
      Authorization: `Bearer ${session.access_token}`,
    },
  });
});
