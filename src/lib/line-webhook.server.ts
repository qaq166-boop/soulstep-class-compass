/**
 * The LINE webhook (server-only): POST /api/line/webhook.
 *
 * LINE calls it whenever someone messages the Official Account. The only
 * thing it acts on is a linking code: when a parent sends the code from
 * their home page, the sender's LINE user ID is stored on every student
 * linked to that parent, so later push notifications know where to go.
 *
 * The x-line-signature header is verified with HMAC-SHA256 over the raw body
 * using the Channel Secret. When the secret is not configured, verification
 * is skipped (logged as a warning) and the handler still only acts on a
 * valid, unused, unexpired code — a wrong guess binds nothing.
 *
 * Binding is idempotent: sending the same code twice, or a LINE retry
 * delivering the same event twice, stores the same user ID again. Only
 * 1:1 user chats are bound; group and room messages are ignored.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { isLineLinkCodeShape, normalizeLineLinkCode } from "./line-link-code";

type Db = SupabaseClient<Database>;

export function verifyLineSignature(
  rawBody: string,
  signature: string | null,
  secret: string,
): boolean {
  if (!signature) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("base64");
  const given = Buffer.from(signature, "utf8");
  const wanted = Buffer.from(expected, "utf8");
  if (given.length !== wanted.length) return false;
  return timingSafeEqual(given, wanted);
}

type LineWebhookEvent = {
  type?: unknown;
  source?: { type?: unknown; userId?: unknown };
  message?: { type?: unknown; text?: unknown };
};

function eventCodeText(event: LineWebhookEvent): string | null {
  if (event.type !== "message") return null;
  if (event.source?.type !== "user" || typeof event.source.userId !== "string") return null;
  if (event.message?.type !== "text" || typeof event.message.text !== "string") return null;
  const normalized = normalizeLineLinkCode(event.message.text);
  return isLineLinkCodeShape(normalized) ? normalized : null;
}

type LinkCodeRow = { id: string; parent_user_id: string };

async function findActiveCode(db: Db, code: string): Promise<LinkCodeRow | null> {
  const { data, error } = await db
    .from("parent_line_link_codes")
    .select("id, parent_user_id")
    .eq("code", code)
    .is("used_at", null)
    .is("revoked_at", null)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (error || !data) return null;
  return data;
}

/** Stores the sender's LINE user ID on every student linked to the parent. */
async function bindParentLine(db: Db, parentUserId: string, lineUserId: string): Promise<number> {
  const { data: links, error } = await db
    .from("parent_student_links")
    .select("student_id")
    .eq("parent_user_id", parentUserId);
  if (error || !links || links.length === 0) return 0;
  const studentIds = [...new Set(links.map((link) => link.student_id))];
  const { error: updateError } = await db
    .from("students")
    .update({ line_user_id: lineUserId })
    .in("id", studentIds);
  if (updateError) return 0;
  return studentIds.length;
}

export type LineWebhookResult = {
  /** HTTP status the route should answer with. */
  status: number;
  /** How many webhook events were looked at. */
  processed: number;
  /** How many parents were bound by this delivery. */
  linked: number;
};

/**
 * Handles one LINE webhook delivery. `supabase` is the service-role client:
 * the codes table is readable only by the service role, and the student
 * update must run for parents the caller is not logged in as.
 */
export async function handleLineWebhook(opts: {
  rawBody: string;
  signature: string | null;
  channelSecret: string | null | undefined;
  supabase: Db;
}): Promise<LineWebhookResult> {
  const { rawBody, signature, channelSecret, supabase } = opts;
  if (channelSecret) {
    if (!verifyLineSignature(rawBody, signature, channelSecret)) {
      return { status: 401, processed: 0, linked: 0 };
    }
  } else {
    console.warn("[line] LINE_CHANNEL_SECRET is not set; webhook signature is not verified");
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody) as unknown;
  } catch {
    return { status: 400, processed: 0, linked: 0 };
  }
  const events = (payload as { events?: unknown })?.events;
  if (!Array.isArray(events)) return { status: 400, processed: 0, linked: 0 };

  let linked = 0;
  for (const event of events as LineWebhookEvent[]) {
    const code = eventCodeText(event);
    if (!code) continue;
    const lineUserId = event.source?.userId as string;
    const row = await findActiveCode(supabase, code);
    if (!row) continue;
    const bound = await bindParentLine(supabase, row.parent_user_id, lineUserId);
    if (bound === 0) continue;
    const { error } = await supabase
      .from("parent_line_link_codes")
      .update({ used_at: new Date().toISOString() })
      .eq("id", row.id);
    if (error) continue;
    linked += 1;
  }
  return { status: 200, processed: events.length, linked };
}
