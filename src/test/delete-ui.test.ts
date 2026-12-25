import { describe, expect, it } from "vitest";
import { excludeDeletedSlots, isDeletedSlot } from "@/lib/makeup-slots";

describe("isDeletedSlot", () => {
  it("deleted_at 為 null 時不是已刪除", () => {
    expect(isDeletedSlot({ deleted_at: null })).toBe(false);
  });

  it("deleted_at 缺失時不是已刪除", () => {
    expect(isDeletedSlot({ deleted_at: undefined })).toBe(false);
  });

  it("deleted_at 有時間戳記時是已刪除", () => {
    expect(isDeletedSlot({ deleted_at: "2026-12-25T12:00:00Z" })).toBe(true);
  });
});

describe("excludeDeletedSlots", () => {
  const open = { id: "a", deleted_at: null };
  const deleted = { id: "b", deleted_at: "2026-12-25T12:00:00Z" };
  const alsoOpen = { id: "c", deleted_at: null };

  it("只留下未刪除的時段，順序不變", () => {
    expect(excludeDeletedSlots([open, deleted, alsoOpen])).toEqual([open, alsoOpen]);
  });

  it("空陣列回傳空陣列", () => {
    expect(excludeDeletedSlots([])).toEqual([]);
  });

  it("全部刪除時回傳空陣列", () => {
    expect(excludeDeletedSlots([deleted, { ...deleted, id: "d" }])).toEqual([]);
  });

  it("沒有刪除時原樣回傳", () => {
    expect(excludeDeletedSlots([open, alsoOpen])).toEqual([open, alsoOpen]);
  });

  it("deleted_at 缺失的時段視為未刪除", () => {
    expect(excludeDeletedSlots([{ id: "e", deleted_at: undefined }, deleted])).toEqual([
      { id: "e", deleted_at: undefined },
    ]);
  });

  it("不修改原陣列", () => {
    const slots = [open, deleted, alsoOpen];
    excludeDeletedSlots(slots);
    expect(slots).toEqual([open, deleted, alsoOpen]);
  });
});
