/**
 * The parent ↔ LINE binding, server-side (service-role client: the
 * parent_line_link_codes table is readable only by the service role).
 *
 * A parent's home page shows their current linking code; they send it to the
 * Official Account once, and the webhook stores the sender's LINE user ID on
 * every student linked to that parent. The plaintext code is stored (not a
 * hash) so the home page can keep showing the same code until it is used or
 * expires — the table is service-role-only, the code is single-use and
 * expires in 30 days, and binding only discloses class notifications.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { generateLineLinkCode } from "./line-link-code";

type Db = SupabaseClient<Database>;

/** A linking code stays usable this long after it is created. */
export const LINK_CODE_TTL_DAYS = 30;

export type LineLinkCodeState = {
  /** True when at least one of the parent's students already has a LINE user ID. */
  linked: boolean;
  /** The current usable code, or null when there is none (regenerate to make one). */
  code: string | null;
  /** When the current code expires, or null when there is none. */
  expiresAt: string | null;
};

type LinkCodeRow = {
  id: string;
  code: string;
  expires_at: string;
};

async function activeCodeFor(db: Db, parentUserId: string): Promise<LinkCodeRow | null> {
  const { data, error } = await db
    .from("parent_line_link_codes")
    .select("id, code, expires_at")
    .eq("parent_user_id", parentUserId)
    .is("used_at", null)
    .is("revoked_at", null)
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error || !data) return null;
  return data;
}

/** True when any student linked to this parent already has a LINE user ID. */
export async function isParentLineLinked(db: Db, parentUserId: string): Promise<boolean> {
  const { data: links, error } = await db
    .from("parent_student_links")
    .select("student_id")
    .eq("parent_user_id", parentUserId);
  if (error || !links || links.length === 0) return false;
  const studentIds = links.map((link) => link.student_id);
  const { data: bound, error: boundError } = await db
    .from("students")
    .select("id")
    .in("id", studentIds)
    .not("line_user_id", "is", null)
    .limit(1);
  if (boundError || !bound) return false;
  return bound.length > 0;
}

async function revokeActiveCodes(db: Db, parentUserId: string): Promise<void> {
  const { error } = await db
    .from("parent_line_link_codes")
    .update({ revoked_at: new Date().toISOString() })
    .eq("parent_user_id", parentUserId)
    .is("used_at", null)
    .is("revoked_at", null);
  if (error) throw new Error("revoke failed");
}

async function insertCode(db: Db, parentUserId: string): Promise<LinkCodeRow> {
  // A code collision is very unlikely (31^6 combinations); retry a few times
  // rather than failing the parent's request over it.
  for (let attempt = 0; attempt < 3; attempt++) {
    const code = generateLineLinkCode();
    const expiresAt = new Date(Date.now() + LINK_CODE_TTL_DAYS * 86_400_000).toISOString();
    const { data, error } = await db
      .from("parent_line_link_codes")
      .insert({ parent_user_id: parentUserId, code, expires_at: expiresAt })
      .select("id, code, expires_at")
      .single();
    if (!error && data) return data;
    if (error?.code !== "23505") throw new Error("create code failed");
  }
  throw new Error("create code failed");
}

/**
 * Returns the parent's linking-code state, creating a code when there is no
 * usable one (or when regenerate is set, which revokes the old code first).
 * Throws on database failure; the caller turns that into an error state.
 */
export async function getOrCreateLineLinkCode(
  db: Db,
  parentUserId: string,
  opts: { regenerate?: boolean } = {},
): Promise<LineLinkCodeState> {
  const linked = await isParentLineLinked(db, parentUserId);
  if (opts.regenerate) {
    await revokeActiveCodes(db, parentUserId);
    const created = await insertCode(db, parentUserId);
    return { linked, code: created.code, expiresAt: created.expires_at };
  }
  const existing = await activeCodeFor(db, parentUserId);
  if (existing) {
    return { linked, code: existing.code, expiresAt: existing.expires_at };
  }
  const created = await insertCode(db, parentUserId);
  return { linked, code: created.code, expiresAt: created.expires_at };
}
