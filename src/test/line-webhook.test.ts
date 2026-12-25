import { createHmac } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { Database } from "@/integrations/supabase/types";
import { handleLineWebhook, verifyLineSignature } from "@/lib/line-webhook.server";
import { createFakeSupabase } from "./fake-supabase";

const SECRET = "test-channel-secret";
const FUTURE = new Date(Date.now() + 30 * 86_400_000).toISOString();
const PAST = new Date(Date.now() - 86_400_000).toISOString();

function sign(rawBody: string, secret: string = SECRET): string {
  return createHmac("sha256", secret).update(rawBody).digest("base64");
}

function webhookBody(events: unknown[]): string {
  return JSON.stringify({ destination: "Uoa", events });
}

function textEvent(text: string, userId = "U123"): Record<string, unknown> {
  return {
    type: "message",
    source: { type: "user", userId },
    message: { type: "text", text },
  };
}

function seedDb() {
  return createFakeSupabase({
    parent_line_link_codes: [
      {
        id: "code-1",
        parent_user_id: "parent-1",
        code: "ABC234",
        created_at: new Date().toISOString(),
        expires_at: FUTURE,
        used_at: null,
        revoked_at: null,
      },
      {
        id: "code-used",
        parent_user_id: "parent-1",
        code: "USED99",
        created_at: new Date().toISOString(),
        expires_at: FUTURE,
        used_at: new Date().toISOString(),
        revoked_at: null,
      },
      {
        id: "code-expired",
        parent_user_id: "parent-1",
        code: "PAST99",
        created_at: new Date().toISOString(),
        expires_at: PAST,
        used_at: null,
        revoked_at: null,
      },
    ],
    parent_student_links: [
      { student_id: "s1", parent_user_id: "parent-1" },
      { student_id: "s2", parent_user_id: "parent-1" },
    ],
    students: [
      { id: "s1", line_user_id: null },
      { id: "s2", line_user_id: null },
    ],
  });
}

const asClient = (db: ReturnType<typeof createFakeSupabase>) =>
  db as unknown as SupabaseClient<Database>;

describe("verifyLineSignature", () => {
  it("accepts the HMAC-SHA256 signature LINE sends", () => {
    const body = webhookBody([textEvent("ABC234")]);
    expect(verifyLineSignature(body, sign(body), SECRET)).toBe(true);
  });

  it("rejects a wrong signature, a missing signature and a tampered body", () => {
    const body = webhookBody([textEvent("ABC234")]);
    expect(verifyLineSignature(body, sign(body, "other-secret"), SECRET)).toBe(false);
    expect(verifyLineSignature(body, null, SECRET)).toBe(false);
    expect(verifyLineSignature(`${body} `, sign(body), SECRET)).toBe(false);
  });
});

describe("handleLineWebhook", () => {
  it("binds the sender's LINE user ID when the text is a valid code", async () => {
    const db = seedDb();
    const rawBody = webhookBody([textEvent("abc234")]);
    const result = await handleLineWebhook({
      rawBody,
      signature: sign(rawBody),
      channelSecret: SECRET,
      supabase: asClient(db),
    });
    expect(result).toEqual({ status: 200, processed: 1, linked: 1 });
    const students = db.tables["students"] ?? [];
    expect(students.find((s) => s["id"] === "s1")?.["line_user_id"]).toBe("U123");
    expect(students.find((s) => s["id"] === "s2")?.["line_user_id"]).toBe("U123");
    const code = (db.tables["parent_line_link_codes"] ?? []).find((c) => c["id"] === "code-1");
    expect(code?.["used_at"]).not.toBeNull();
  });

  it("ignores a text that is not a code and binds nothing", async () => {
    const db = seedDb();
    const rawBody = webhookBody([textEvent("今天天氣很好")]);
    const result = await handleLineWebhook({
      rawBody,
      signature: sign(rawBody),
      channelSecret: SECRET,
      supabase: asClient(db),
    });
    expect(result).toEqual({ status: 200, processed: 1, linked: 0 });
    expect(db.tables["students"]?.every((s) => s["line_user_id"] === null)).toBe(true);
  });

  it("ignores used and expired codes", async () => {
    const db = seedDb();
    for (const code of ["USED99", "PAST99"]) {
      const rawBody = webhookBody([textEvent(code)]);
      const result = await handleLineWebhook({
        rawBody,
        signature: sign(rawBody),
        channelSecret: SECRET,
        supabase: asClient(db),
      });
      expect(result.linked).toBe(0);
    }
    expect(db.tables["students"]?.every((s) => s["line_user_id"] === null)).toBe(true);
  });

  it("ignores follow events and group messages", async () => {
    const db = seedDb();
    const rawBody = webhookBody([
      { type: "follow", source: { type: "user", userId: "U999" } },
      {
        type: "message",
        source: { type: "group", groupId: "G1", userId: "U999" },
        message: { type: "text", text: "ABC234" },
      },
    ]);
    const result = await handleLineWebhook({
      rawBody,
      signature: sign(rawBody),
      channelSecret: SECRET,
      supabase: asClient(db),
    });
    expect(result).toEqual({ status: 200, processed: 2, linked: 0 });
    expect(db.tables["students"]?.every((s) => s["line_user_id"] === null)).toBe(true);
  });

  it("rejects a delivery with a bad signature and touches nothing", async () => {
    const db = seedDb();
    const rawBody = webhookBody([textEvent("ABC234")]);
    const result = await handleLineWebhook({
      rawBody,
      signature: sign(rawBody, "wrong-secret"),
      channelSecret: SECRET,
      supabase: asClient(db),
    });
    expect(result.status).toBe(401);
    expect(result.linked).toBe(0);
    expect(db.tables["students"]?.every((s) => s["line_user_id"] === null)).toBe(true);
  });

  it("still binds on a valid code when no secret is configured", async () => {
    const db = seedDb();
    const rawBody = webhookBody([textEvent("ABC234")]);
    const result = await handleLineWebhook({
      rawBody,
      signature: null,
      channelSecret: null,
      supabase: asClient(db),
    });
    expect(result.status).toBe(200);
    expect(result.linked).toBe(1);
  });

  it("rejects a body that is not JSON", async () => {
    const db = seedDb();
    const rawBody = "not json";
    const result = await handleLineWebhook({
      rawBody,
      signature: sign(rawBody),
      channelSecret: SECRET,
      supabase: asClient(db),
    });
    expect(result.status).toBe(400);
    expect(result.linked).toBe(0);
  });
});
