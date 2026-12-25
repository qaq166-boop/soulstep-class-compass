import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { monthBounds } from "./class-calendar";
import { todayInTaipei } from "./format";

type BookingStatus = Database["public"]["Enums"]["booking_status"];

const BOOKING_SELECT =
  "id, status, parent_note, admin_note, created_at, updated_at, student_id, slot_id, makeup_for_session_id, makeup_for:class_sessions!makeup_bookings_makeup_for_session_id_fkey(class_date), student:students(id, name, class_name), slot:makeup_slots(id, slot_date, start_time, end_time, location), attendance:attendance_records(status), transactions:class_balance_transactions(type, amount, balance_after, created_at)" as const;

let renewing: Promise<void> | null = null;
/**
 * Starts any billing period that has begun (balance back to the plan's classes, classes generated) before data is read,
 * so nobody has to do it by hand each month. The database decides which students the caller may renew.
 */
function ensurePeriods(): Promise<void> {
  renewing ??= (async () => {
    const { error } = await supabase.rpc("renew_due_periods");
    if (error) console.error("[periods]", error.message);
  })().finally(() => {
    renewing = null;
  });
  return renewing;
}

// Row-level security decides what comes back: a parent gets only linked children, an admin gets everything.
export const studentsQuery = () =>
  queryOptions({
    queryKey: ["students"],
    queryFn: async () => {
      await ensurePeriods();
      const { data, error } = await supabase
        .from("students")
        .select(
          "id, name, class_name, is_active, plan, balance, used_classes, created_at, schedules:student_class_schedules(weekday, start_time, is_active)",
        )
        .order("is_active", { ascending: false })
        .order("name");
      if (error) throw error;
      return data;
    },
  });

export const studentQuery = (id: string) =>
  queryOptions({
    queryKey: ["students", id],
    queryFn: async () => {
      await ensurePeriods();
      const { data, error } = await supabase
        .from("students")
        .select("id, name, class_name, is_active, plan, balance, used_classes, created_at")
        .eq("id", id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

export const transactionsQuery = (studentId: string) =>
  queryOptions({
    queryKey: ["transactions", studentId],
    queryFn: async () => {
      await ensurePeriods();
      const { data, error } = await supabase
        .from("class_balance_transactions")
        .select("id, type, amount, balance_after, note, reverses_transaction_id, created_at")
        .eq("student_id", studentId)
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      return data;
    },
  });

export const linksQuery = (studentId: string) =>
  queryOptions({
    queryKey: ["links", studentId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("parent_student_links")
        .select("id, parent_phone, parent_user_id, relationship, created_at")
        .eq("student_id", studentId)
        .order("created_at");
      if (error) throw error;
      return data;
    },
  });

export const openSlotsQuery = () =>
  queryOptions({
    queryKey: ["slots", "open"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("makeup_slots")
        .select(
          "id, slot_date, start_time, end_time, capacity, booked_count, location, note, status, class_name, deleted_at",
        )
        .eq("status", "open")
        .is("deleted_at", null)
        .gte("slot_date", todayInTaipei())
        .order("slot_date")
        .order("start_time")
        .limit(100);
      if (error) throw error;
      return data;
    },
  });

export const allSlotsQuery = () =>
  queryOptions({
    queryKey: ["slots", "all"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("makeup_slots")
        .select(
          "id, slot_date, start_time, end_time, capacity, booked_count, location, note, status, class_name, template_id, deleted_at",
        )
        .is("deleted_at", null)
        .order("slot_date", { ascending: false })
        .order("start_time")
        .limit(300);
      if (error) throw error;
      return data;
    },
  });

/** Weekly recurring makeup slot templates, for the teacher's template management. Admins only (RLS). */
export const slotTemplatesQuery = () =>
  queryOptions({
    queryKey: ["slot-templates"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("makeup_slot_templates")
        .select(
          "id, weekday, start_time, end_time, capacity, class_name, location, is_active, created_at",
        )
        .order("weekday")
        .order("start_time")
        .limit(100);
      if (error) throw error;
      return data;
    },
  });

/** Open practice slots a parent can book: not deleted, today or later. Practice never deducts, so no balance is involved. */
export const openPracticeSlotsQuery = () =>
  queryOptions({
    queryKey: ["practice-slots", "open"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("practice_slots")
        .select(
          "id, slot_date, start_time, end_time, capacity, booked_count, location, status, class_name, template_id, deleted_at",
        )
        .eq("status", "open")
        .is("deleted_at", null)
        .gte("slot_date", todayInTaipei())
        .order("slot_date")
        .order("start_time")
        .limit(100);
      if (error) throw error;
      return data;
    },
  });

/** Every practice slot for the teacher's list, newest first; soft-deleted ones are left out. */
export const allPracticeSlotsQuery = () =>
  queryOptions({
    queryKey: ["practice-slots", "all"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("practice_slots")
        .select(
          "id, slot_date, start_time, end_time, capacity, booked_count, location, status, class_name, template_id, deleted_at",
        )
        .is("deleted_at", null)
        .order("slot_date", { ascending: false })
        .order("start_time")
        .limit(300);
      if (error) throw error;
      return data;
    },
  });

/** Weekly recurring practice slot templates, for the teacher's template management and the parent's fixed weekly booking. */
export const practiceSlotTemplatesQuery = () =>
  queryOptions({
    queryKey: ["practice-slot-templates"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("practice_slot_templates")
        .select(
          "id, weekday, start_time, end_time, capacity, class_name, location, is_active, created_at",
        )
        .order("weekday")
        .order("start_time")
        .limit(100);
      if (error) throw error;
      return data;
    },
  });

const PRACTICE_BOOKING_SELECT =
  "id, booking_type, status, booked_at, cancel_note, created_at, student_id, slot_id, template_id, student:students(id, name, class_name), slot:practice_slots(id, slot_date, start_time, end_time, location, status, template_id, deleted_at), template:practice_slot_templates(id, weekday, start_time, end_time, location, class_name, is_active)" as const;

/**
 * Practice bookings. Row-level security decides what comes back: a parent gets only
 * linked children, an admin gets everything. Practice bookings never touch balances.
 */
export const practiceBookingsQuery = (studentId?: string) =>
  queryOptions({
    queryKey: ["practice-bookings", studentId ?? "all"],
    queryFn: async () => {
      let query = supabase.from("practice_bookings").select(PRACTICE_BOOKING_SELECT);
      if (studentId) query = query.eq("student_id", studentId);
      const { data, error } = await query.order("created_at", { ascending: false }).limit(300);
      if (error) throw error;
      return data;
    },
  });

/** Who is coming to practice on one day: one-off and fixed weekly bookings together. Admin only (the database enforces it). */
export const practiceParticipantsQuery = (date: string) =>
  queryOptions({
    queryKey: ["practice-participants", date],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_practice_participants", { p_date: date });
      if (error) throw error;
      return data ?? [];
    },
  });

export const bookingsQuery = (filter: { status?: BookingStatus; studentId?: string } = {}) =>
  queryOptions({
    queryKey: ["bookings", filter.status ?? "all", filter.studentId ?? "all"],
    queryFn: async () => {
      let query = supabase.from("makeup_bookings").select(BOOKING_SELECT);
      if (filter.status) query = query.eq("status", filter.status);
      if (filter.studentId) query = query.eq("student_id", filter.studentId);
      const { data, error } = await query.order("created_at", { ascending: false }).limit(300);
      if (error) throw error;
      return data;
    },
  });

export const settingsQuery = () =>
  queryOptions({
    queryKey: ["settings"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("app_settings")
        .select(
          "makeup_completion_deduction, no_show_deduction, cancellation_deduction, parent_sms_activation_enabled, updated_at",
        )
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

export const dashboardQuery = () =>
  queryOptions({
    queryKey: ["dashboard"],
    queryFn: async () => {
      const today = todayInTaipei();
      const [students, pending, upcoming] = await Promise.all([
        supabase
          .from("students")
          .select("id", { count: "exact", head: true })
          .eq("is_active", true),
        supabase
          .from("makeup_bookings")
          .select("id", { count: "exact", head: true })
          .eq("status", "pending"),
        supabase
          .from("makeup_slots")
          .select("id, slot_date, start_time, end_time, capacity, booked_count, location, status")
          .gte("slot_date", today)
          .neq("status", "cancelled")
          .is("deleted_at", null)
          .order("slot_date")
          .order("start_time")
          .limit(6),
      ]);
      const error = students.error ?? pending.error ?? upcoming.error;
      if (error) throw error;
      return {
        activeStudents: students.count ?? 0,
        pendingBookings: pending.count ?? 0,
        upcomingSlots: upcoming.data ?? [],
      };
    },
  });

export const parentAccessQuery = (userIds: string[]) =>
  queryOptions({
    queryKey: ["parent-access", [...new Set(userIds)].sort()],
    queryFn: async () => {
      if (userIds.length === 0) return [];
      const { data, error } = await supabase
        .from("parent_account_access")
        .select("user_id, status")
        .in("user_id", [...new Set(userIds)]);
      if (error) throw error;
      return data;
    },
  });

const SESSION_SELECT =
  "id, student_id, class_date, start_time, end_time, location, status, leave_reason, attendance_note, booking_id" as const;

export const schedulesQuery = (studentId: string) =>
  queryOptions({
    queryKey: ["schedules", studentId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("student_class_schedules")
        .select(
          "id, weekday, start_time, end_time, location, effective_from, effective_to, is_active",
        )
        .eq("student_id", studentId)
        .order("is_active", { ascending: false })
        .order("weekday")
        .order("start_time");
      if (error) throw error;
      return data;
    },
  });

/**
 * One student's classes in a month ("2026-12"). A calendar month holds the end of one billing period (days 1–28)
 * and the start of the next (from the 29th). With autoGenerate, a part that has no classes yet is generated
 * from the fixed schedule; the database decides whether the caller may do that and never creates a class twice.
 */
export const sessionsQuery = (studentId: string, month: string, autoGenerate = false) =>
  queryOptions({
    queryKey: ["sessions", studentId, month],
    queryFn: async () => {
      await ensurePeriods();
      const { first, last } = monthBounds(month);
      const load = () =>
        supabase
          .from("class_sessions")
          .select(SESSION_SELECT)
          .eq("student_id", studentId)
          .gte("class_date", first)
          .lte("class_date", last)
          .order("class_date");
      let result = await load();
      if (result.error) throw result.error;
      if (autoGenerate) {
        const day29 = `${month}-29`;
        const days: string[] = [];
        if (!result.data.some((session) => session.class_date < day29)) days.push(first);
        if (last >= day29 && !result.data.some((session) => session.class_date >= day29))
          days.push(last);
        let created = 0;
        for (const day of days) {
          const generated = await supabase.rpc("generate_class_sessions", {
            p_student: studentId,
            p_month: day,
          });
          if (!generated.error) created += generated.data ?? 0;
        }
        if (created > 0) {
          result = await load();
          if (result.error) throw result.error;
        }
      }
      return result.data;
    },
  });

/** One student's classes in a date range (a billing period or quarter). Read-only: unlike the month query it never generates sessions. */
export const sessionsRangeQuery = (studentId: string, start: string, end: string) =>
  queryOptions({
    queryKey: ["sessions", studentId, "range", start, end],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("class_sessions")
        .select(SESSION_SELECT)
        .eq("student_id", studentId)
        .gte("class_date", start)
        .lte("class_date", end)
        .order("class_date");
      if (error) throw error;
      return data;
    },
  });

/** All of one student's class sessions, newest first, for the parent class record. Read-only: never generates sessions. */
export const sessionsAllQuery = (studentId: string) =>
  queryOptions({
    queryKey: ["sessions", studentId, "all"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("class_sessions")
        .select(SESSION_SELECT)
        .eq("student_id", studentId)
        .order("class_date", { ascending: false })
        .order("start_time", { ascending: false })
        .limit(200);
      if (error) throw error;
      return data;
    },
  });

/** Classes on leave, the ones a makeup booking can be made for. */
export const leaveSessionsQuery = (studentId: string) =>
  queryOptions({
    queryKey: ["sessions", studentId, "leave"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("class_sessions")
        .select(SESSION_SELECT)
        .eq("student_id", studentId)
        .in("status", ["leave_requested", "leave_approved"])
        .order("class_date", { ascending: false })
        .limit(30);
      if (error) throw error;
      return data;
    },
  });

export const sessionsByDateQuery = (date: string) =>
  queryOptions({
    queryKey: ["sessions", "date", date],
    queryFn: async () => {
      await ensurePeriods();
      const { data, error } = await supabase
        .from("class_sessions")
        .select(`${SESSION_SELECT}, student:students(id, name)`)
        .eq("class_date", date)
        .order("start_time")
        .order("id")
        .limit(300);
      if (error) throw error;
      return data;
    },
  });
