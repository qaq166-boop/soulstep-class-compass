import { WEEKDAY_NAMES } from "./class-calendar";

/** The three class levels a makeup slot or template can belong to. */
export const CLASS_NAMES = ["入門班", "初階班", "進階班"] as const;
export type ClassName = (typeof CLASS_NAMES)[number];

/** Weekday options for the template form: 0 = Sunday, as in student_class_schedules. */
export const WEEKDAY_OPTIONS = WEEKDAY_NAMES.map((label, value) => ({
  value,
  label: `週${label}`,
}));

/**
 * Whether a makeup slot is shown to a student: a slot with no class set is open to everyone,
 * otherwise the class names must match exactly (students.class_name is free text).
 * A student with no class set only ever sees slots with no class set.
 */
export function slotVisibleForStudent(
  slotClassName: string | null | undefined,
  studentClassName: string | null | undefined,
): boolean {
  if (!slotClassName) return true;
  if (!studentClassName) return false;
  return slotClassName === studentClassName;
}

/** A makeup slot that was soft-deleted (deleted_at set by admin_delete_makeup_slot). */
export function isDeletedSlot(slot: { deleted_at: string | null | undefined }): boolean {
  return slot.deleted_at != null;
}

export type SlotTemplateLike = {
  weekday: number;
  start_time: string;
  end_time: string;
  class_name: string | null;
  location: string | null;
};

/**
 * The weekly template the teacher is about to add, if an identical one already exists.
 * Two identical templates would generate two slots at the same time every week (the generator
 * only dedupes per template), so the teacher edits the existing template's capacity instead.
 */
export function findDuplicateSlotTemplate<T extends SlotTemplateLike>(
  existing: T[],
  candidate: SlotTemplateLike,
): T | undefined {
  return existing.find(
    (template) =>
      template.weekday === candidate.weekday &&
      template.start_time === candidate.start_time &&
      template.end_time === candidate.end_time &&
      template.class_name === candidate.class_name &&
      template.location === candidate.location,
  );
}

export type BalanceTxnLike = {
  type: string;
  amount: number;
  balance_after: number;
  created_at: string;
};

/**
 * The latest makeup_completed record for a booking: what completing it actually deducted.
 * A booking completed twice has two records (the first was reversed when the completion was
 * cancelled), so the latest — not the first — is the live one. Returns undefined when the
 * booking was completed without deducting (or the records are missing).
 */
export function latestMakeupDeduction(transactions: BalanceTxnLike[]): BalanceTxnLike | undefined {
  return [...transactions]
    .filter((txn) => txn.type === "makeup_completed")
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
}

/**
 * The classes cancelling a completion actually refunds: the live deduction, or the current
 * rule when no deduction record exists. Never the current rule when a record exists — the
 * teacher may have changed the rule after the makeup was completed.
 */
export function refundedClasses(transactions: BalanceTxnLike[], fallback: number): number {
  const deduction = latestMakeupDeduction(transactions);
  return deduction ? Math.abs(deduction.amount) : fallback;
}

/**
 * Drops soft-deleted slots from a list. The slot queries filter them out too; this is
 * defense in depth so a deleted slot never renders even from a stale cache.
 */
export function excludeDeletedSlots<T extends { deleted_at: string | null | undefined }>(
  slots: T[],
): T[] {
  return slots.filter((slot) => !isDeletedSlot(slot));
}

/** "每週五 17:00–18:00" for a template. */
export function templateLabel(template: {
  weekday: number;
  start_time: string;
  end_time: string;
}): string {
  const day = WEEKDAY_NAMES[template.weekday] ?? "?";
  return `每週${day} ${template.start_time.slice(0, 5)}–${template.end_time.slice(0, 5)}`;
}

/** Adds whole days to a YYYY-MM-DD date (UTC math, so no timezone shift). */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  if (!y || !m || !d) return date;
  const at = new Date(Date.UTC(y, m - 1, d + days));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${at.getUTCFullYear()}-${pad(at.getUTCMonth() + 1)}-${pad(at.getUTCDate())}`;
}

/** Default generation window for the "產生補課時段" button: today through 8 weeks out (56 days). */
export function defaultGenerateRange(today: string): { from: string; to: string } {
  return { from: today, to: addDays(today, 56) };
}
