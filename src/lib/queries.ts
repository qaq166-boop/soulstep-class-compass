import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { todayInTaipei } from "./format";

type BookingStatus = Database["public"]["Enums"]["booking_status"];

const BOOKING_SELECT =
  "id, status, parent_note, admin_note, created_at, student_id, slot_id, student:students(id, name, class_name), slot:makeup_slots(id, slot_date, start_time, end_time, location), attendance:attendance_records(status)" as const;

// Row-level security decides what comes back: a parent gets only linked children, an admin gets everything.
export const studentsQuery = () =>
  queryOptions({
    queryKey: ["students"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("students")
        .select("id, name, class_name, is_active, balance, used_classes, created_at")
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
      const { data, error } = await supabase
        .from("students")
        .select("id, name, class_name, is_active, balance, used_classes, created_at")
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
        .select("id, slot_date, start_time, end_time, capacity, booked_count, location, note, status")
        .eq("status", "open")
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
        .select("id, slot_date, start_time, end_time, capacity, booked_count, location, note, status")
        .order("slot_date", { ascending: false })
        .order("start_time")
        .limit(300);
      if (error) throw error;
      return data;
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
        .select("makeup_completion_deduction, no_show_deduction, cancellation_deduction, parent_sms_activation_enabled, updated_at")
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
        supabase.from("students").select("id", { count: "exact", head: true }).eq("is_active", true),
        supabase.from("makeup_bookings").select("id", { count: "exact", head: true }).eq("status", "pending"),
        supabase
          .from("makeup_slots")
          .select("id, slot_date, start_time, end_time, capacity, booked_count, location, status")
          .gte("slot_date", today)
          .neq("status", "cancelled")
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

export const parentAccessQuery = (userIds: string[]) => queryOptions({
  queryKey: ["parent-access", [...new Set(userIds)].sort()],
  queryFn: async () => {
    if (userIds.length === 0) return [];
    const { data, error } = await supabase.from("parent_account_access").select("user_id, status").in("user_id", [...new Set(userIds)]);
    if (error) throw error;
    return data;
  },
});
