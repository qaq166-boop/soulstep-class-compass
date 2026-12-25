import { createFileRoute } from "@tanstack/react-router";

/**
 * LINE webhook: POST /api/line/webhook.
 *
 * LINE calls this whenever someone messages the Official Account. It binds a
 * parent's LINE account when they send their linking code (see
 * src/lib/line-webhook.server.ts). This is a plain server route, not a server
 * function, so LINE can call it with no auth or CSRF token; the
 * x-line-signature header is what authenticates the delivery.
 *
 * Set this URL in OA Manager → Settings → Messaging API → Webhook URL, and
 * turn the webhook on. The deployed base URL plus this path is the value:
 * https://<your-app-domain>/api/line/webhook
 */
export const Route = createFileRoute("/api/line/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const rawBody = await request.text();
          const { handleLineWebhook } = await import("@/lib/line-webhook.server");
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const result = await handleLineWebhook({
            rawBody,
            signature: request.headers.get("x-line-signature"),
            channelSecret: process.env["LINE_CHANNEL_SECRET"] ?? null,
            supabase: supabaseAdmin,
          });
          return Response.json(
            { ok: result.status === 200, linked: result.linked },
            { status: result.status },
          );
        } catch (error) {
          console.error("[line] webhook failed", error instanceof Error ? error.message : error);
          return Response.json({ ok: false }, { status: 500 });
        }
      },
    },
  },
});
