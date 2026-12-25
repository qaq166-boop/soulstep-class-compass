import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CheckCircle2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getLineLinkCode } from "@/lib/line-link.functions";
import { formatSlotDate } from "@/lib/format";

/**
 * The LINE binding card on the parent home page. A LINE user ID is not
 * visible to anyone in the LINE app, so the parent never types one: this
 * card shows a short code, the parent sends it to the Official Account once,
 * and the webhook binds their LINE. Afterwards the leave / booking
 * notifications arrive in their 1:1 chat with the Official Account.
 */
export function LineLinkCard() {
  const getCode = useServerFn(getLineLinkCode);
  const queryClient = useQueryClient();
  const codeQuery = useQuery({
    queryKey: ["line-link-code"],
    queryFn: () => getCode({ data: {} }),
  });
  const regenerate = useMutation({
    mutationFn: () => getCode({ data: { regenerate: true } }),
    onSuccess: async () => {
      toast.success("已換一組新的代碼");
      await queryClient.invalidateQueries({ queryKey: ["line-link-code"] });
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : "換代碼失敗，請稍後再試");
    },
  });

  const state = codeQuery.data;

  return (
    <section
      aria-labelledby="line-link-heading"
      className="rounded-2xl border border-border bg-card px-5 py-4 shadow-soft"
    >
      <h2 id="line-link-heading" className="font-display text-lg font-semibold">
        LINE 通知綁定
      </h2>
      {codeQuery.isPending ? (
        <p className="mt-2 text-sm text-muted-foreground">載入中…</p>
      ) : codeQuery.isError || !state ? (
        <p className="mt-2 text-sm text-muted-foreground">目前無法顯示綁定代碼，請稍後再試。</p>
      ) : state.linked ? (
        <div className="mt-2 space-y-3">
          <p className="flex items-start gap-2 text-sm">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-green-600" aria-hidden />
            <span>已綁定 LINE，之後請假、預約的通知都會傳到你的 LINE。</span>
          </p>
          <Button
            variant="outline"
            size="sm"
            disabled={regenerate.isPending}
            onClick={() => regenerate.mutate()}
          >
            <RefreshCw aria-hidden />
            {regenerate.isPending ? "更換中…" : "換綁其他 LINE 帳號"}
          </Button>
        </div>
      ) : (
        <div className="mt-2 space-y-3">
          <p className="text-sm text-muted-foreground">
            請把這組代碼傳到官方 LINE，系統就會綁定你的 LINE，之後請假、預約的通知都會傳到你的
            LINE。
          </p>
          <p className="font-mono text-3xl font-bold tracking-[0.35em]">{state.code ?? "—"}</p>
          {state.expiresAt ? (
            <p className="text-xs text-muted-foreground">
              代碼有效期限至 {formatSlotDate(state.expiresAt.slice(0, 10))}
            </p>
          ) : null}
          <Button
            variant="outline"
            size="sm"
            disabled={regenerate.isPending}
            onClick={() => regenerate.mutate()}
          >
            <RefreshCw aria-hidden />
            {regenerate.isPending ? "更換中…" : "換一組代碼"}
          </Button>
        </div>
      )}
    </section>
  );
}
