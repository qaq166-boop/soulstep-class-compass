import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { PLAN_CLASSES, PLAN_LABEL, type BillingPlan } from "./class-calendar";

/** Ledger note for the classes a new student receives on creation. */
export function initialPeriodGrantNote(plan: BillingPlan): string {
  return `新學生加入：本期${PLAN_LABEL[plan]}堂數 ${PLAN_CLASSES[plan]} 堂`;
}

/**
 * Gives a new student their current period's classes (monthly 4, quarterly 12) through the
 * ledger, so the grant is auditable like any other balance change. Later periods are reset to
 * the plan grant by renew_due_periods; this only covers the period the student joins in, which
 * renewal never grants because the insert trigger already marks that period as started.
 */
export async function grantInitialPeriodClasses(
  supabase: SupabaseClient<Database>,
  studentId: string,
  plan: BillingPlan,
): Promise<{ error: { code?: string; message: string } | null }> {
  const { error } = await supabase.rpc("admin_post_transaction", {
    p_student: studentId,
    p_type: "add",
    p_amount: PLAN_CLASSES[plan],
    p_note: initialPeriodGrantNote(plan),
  });
  return { error };
}
