import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { Database } from "@/integrations/supabase/types";
import { getOrCreateLineLinkCode, isParentLineLinked } from "@/lib/line-link.server";
import { createFakeSupabase } from "./fake-supabase";

const asClient = (db: ReturnType<typeof createFakeSupabase>) =>
  db as unknown as SupabaseClient<Database>;

function seedDb() {
  return createFakeSupabase({
    parent_student_links: [
      { student_id: "s1", parent_user_id: "parent-1" },
      { student_id: "s2", parent_user_id: "parent-1" },
      { student_id: "s3", parent_user_id: "parent-2" },
    ],
    students: [
      { id: "s1", line_user_id: null },
      { id: "s2", line_user_id: null },
      { id: "s3", line_user_id: "U999" },
    ],
    parent_line_link_codes: [],
  });
}

describe("isParentLineLinked", () => {
  it("is false when none of the parent's students has a LINE ID", async () => {
    expect(await isParentLineLinked(asClient(seedDb()), "parent-1")).toBe(false);
  });

  it("is true when any linked student has a LINE ID", async () => {
    expect(await isParentLineLinked(asClient(seedDb()), "parent-2")).toBe(true);
  });

  it("is false for a parent with no linked students", async () => {
    expect(await isParentLineLinked(asClient(seedDb()), "parent-9")).toBe(false);
  });
});

describe("getOrCreateLineLinkCode", () => {
  it("creates a code for a parent with none and returns it again on the next call", async () => {
    const db = seedDb();
    const first = await getOrCreateLineLinkCode(asClient(db), "parent-1");
    expect(first.linked).toBe(false);
    expect(first.code).toMatch(/^[A-Z0-9]{6}$/);
    expect(first.expiresAt).not.toBeNull();

    const second = await getOrCreateLineLinkCode(asClient(db), "parent-1");
    expect(second.code).toBe(first.code);
    expect(second.expiresAt).toBe(first.expiresAt);
    expect((db.tables["parent_line_link_codes"] ?? []).length).toBe(1);
  });

  it("reports linked when a student already has a LINE ID", async () => {
    const state = await getOrCreateLineLinkCode(asClient(seedDb()), "parent-2");
    expect(state.linked).toBe(true);
    expect(state.code).toMatch(/^[A-Z0-9]{6}$/);
  });

  it("regenerate revokes the old code and makes a new one", async () => {
    const db = seedDb();
    const first = await getOrCreateLineLinkCode(asClient(db), "parent-1");
    const second = await getOrCreateLineLinkCode(asClient(db), "parent-1", { regenerate: true });
    expect(second.code).not.toBe(first.code);
    const rows = db.tables["parent_line_link_codes"] ?? [];
    expect(rows.length).toBe(2);
    expect(rows.find((r) => r["code"] === first.code)?.["revoked_at"]).not.toBeNull();
    expect(rows.find((r) => r["code"] === second.code)?.["revoked_at"] ?? null).toBeNull();
  });
});
