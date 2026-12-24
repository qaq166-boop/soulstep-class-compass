import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import type { ActionResult } from "@/lib/action-result";

type ActionFn<T> = (opts: { data: T }) => Promise<ActionResult>;

/** Runs a write on the server, shows the outcome, and refreshes everything on screen. */
export function useAction<T>(serverFn: ActionFn<T>, successMessage: string, onDone?: () => void) {
  const call = useServerFn(serverFn);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: T) => {
      const result = await call({ data });
      if (!result.ok) throw new Error(result.error);
    },
    onSuccess: async () => {
      toast.success(successMessage);
      onDone?.();
      await queryClient.invalidateQueries();
    },
    onError: (error) => {
      onError: (error) => {
  console.error("[useAction error]", error);
  const message = error instanceof Error ? error.message : String(error);
  toast.error(message || "未知錯誤");
},
    },
  });
}
