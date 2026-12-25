/**
 * Reads the details a LINE push notification needs, from the caller's own
 * Supabase client (row-level security applies, so a parent only ever reads
 * their own children's rows). Every fetcher returns null on any failure —
 * including when the students.line_user_id column does not exist yet because
 * migration 0024 has not been applied — so the caller simply skips the
 * notification and the parent's action still succeeds.
 *
 * Callers fetch the details BEFORE running the action: for a cancel, the row
 * is still in its pre-cancel state, which is the state the message describes.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { LineSlotDetails, LineWeeklyDetails } from "./line-notify.server";

type Db = SupabaseClient<Database>;

export type LineNotifyTarget = {
  lineUserId: string | null;
  studentName: string;
  className: string | null;
};

type StudentRow = {
  id: string;
  name: string;
  class_name: string | null;
  line_user_id: string | null;
};

async function getStudent(db: Db, studentId: string): Promise<StudentRow | null> {
  const { data, error } = await db
    .from("students")
    .select("id, name, class_name, line_user_id")
    .eq("id", studentId)
    .maybeSingle();
  if (error || !data) return null;
  return data;
}

function toTarget(student: StudentRow): LineNotifyTarget {
  return {
    lineUserId: student.line_user_id,
    studentName: student.name,
    className: student.class_name,
  };
}

type SlotRow = {
  slot_date: string;
  start_time: string;
  end_time: string;
  location: string | null;
};

async function getMakeupSlot(db: Db, slotId: string): Promise<SlotRow | null> {
  const { data, error } = await db
    .from("makeup_slots")
    .select("slot_date, start_time, end_time, location")
    .eq("id", slotId)
    .maybeSingle();
  if (error || !data) return null;
  return data;
}

/** 1. Leave: the class session carries the student and the class time. */
export async function getLeaveTarget(
  db: Db,
  sessionId: string,
): Promise<(LineNotifyTarget & LineSlotDetails) | null> {
  try {
    const { data, error } = await db
      .from("class_sessions")
      .select(
        "class_date, start_time, end_time, student:students(id, name, class_name, line_user_id)",
      )
      .eq("id", sessionId)
      .maybeSingle();
    if (error || !data?.student) return null;
    return {
      ...toTarget(data.student),
      date: data.class_date,
      startTime: data.start_time,
      endTime: data.end_time,
    };
  } catch {
    return null;
  }
}

/** 2. Makeup booked: the slot and the student are known from the request. */
export async function getMakeupBookingTarget(
  db: Db,
  slotId: string,
  studentId: string,
): Promise<(LineNotifyTarget & LineSlotDetails) | null> {
  try {
    const [slot, student] = await Promise.all([
      getMakeupSlot(db, slotId),
      getStudent(db, studentId),
    ]);
    if (!slot || !student) return null;
    return {
      ...toTarget(student),
      date: slot.slot_date,
      startTime: slot.start_time,
      endTime: slot.end_time,
      location: slot.location,
    };
  } catch {
    return null;
  }
}

type BookingRow = {
  student: StudentRow | null;
  slot: SlotRow | null;
};

/** 4. Makeup cancelled: read the booking (with its student and slot) first. */
export async function getMakeupCancelTarget(
  db: Db,
  bookingId: string,
): Promise<(LineNotifyTarget & LineSlotDetails) | null> {
  try {
    const { data, error } = await db
      .from("makeup_bookings")
      .select(
        "student:students(id, name, class_name, line_user_id), slot:makeup_slots(slot_date, start_time, end_time, location)",
      )
      .eq("id", bookingId)
      .maybeSingle();
    if (error || !data) return null;
    const row = data as unknown as BookingRow;
    if (!row.student || !row.slot) return null;
    return {
      ...toTarget(row.student),
      date: row.slot.slot_date,
      startTime: row.slot.start_time,
      endTime: row.slot.end_time,
      location: row.slot.location,
    };
  } catch {
    return null;
  }
}

type PracticeSlotRow = SlotRow;

async function getPracticeSlot(db: Db, slotId: string): Promise<PracticeSlotRow | null> {
  const { data, error } = await db
    .from("practice_slots")
    .select("slot_date, start_time, end_time, location")
    .eq("id", slotId)
    .maybeSingle();
  if (error || !data) return null;
  return data;
}

/** 3. Practice booked (one-off): the slot and the student are known. */
export async function getPracticeSlotTarget(
  db: Db,
  slotId: string,
  studentId: string,
): Promise<(LineNotifyTarget & LineSlotDetails) | null> {
  try {
    const [slot, student] = await Promise.all([
      getPracticeSlot(db, slotId),
      getStudent(db, studentId),
    ]);
    if (!slot || !student) return null;
    return {
      ...toTarget(student),
      date: slot.slot_date,
      startTime: slot.start_time,
      endTime: slot.end_time,
      location: slot.location,
    };
  } catch {
    return null;
  }
}

type PracticeTemplateRow = {
  weekday: number;
  start_time: string;
  end_time: string;
  location: string | null;
};

/** 3. Practice booked (fixed weekly): the template and the student are known. */
export async function getPracticeTemplateTarget(
  db: Db,
  templateId: string,
  studentId: string,
): Promise<(LineNotifyTarget & LineWeeklyDetails) | null> {
  try {
    const [{ data: template, error }, student] = await Promise.all([
      db
        .from("practice_slot_templates")
        .select("weekday, start_time, end_time, location")
        .eq("id", templateId)
        .maybeSingle(),
      getStudent(db, studentId),
    ]);
    if (error || !template || !student) return null;
    return {
      ...toTarget(student),
      weekday: template.weekday,
      startTime: template.start_time,
      endTime: template.end_time,
      location: template.location,
    };
  } catch {
    return null;
  }
}

type PracticeBookingRow = {
  booking_type: string;
  student: StudentRow | null;
  slot: PracticeSlotRow | null;
  template: PracticeTemplateRow | null;
};

/**
 * 5. Practice cancelled: a one-off booking points at a slot, a fixed weekly
 * booking at a template. The returned shape says which one it is.
 */
export async function getPracticeCancelTarget(
  db: Db,
  bookingId: string,
): Promise<
  | (LineNotifyTarget & LineSlotDetails & { isRecurring: false })
  | (LineNotifyTarget & LineWeeklyDetails & { isRecurring: true })
  | null
> {
  try {
    const { data, error } = await db
      .from("practice_bookings")
      .select(
        "booking_type, student:students(id, name, class_name, line_user_id), slot:practice_slots(slot_date, start_time, end_time, location), template:practice_slot_templates(weekday, start_time, end_time, location)",
      )
      .eq("id", bookingId)
      .maybeSingle();
    if (error || !data) return null;
    const row = data as unknown as PracticeBookingRow;
    if (!row.student) return null;
    if (row.booking_type === "recurring" && row.template) {
      return {
        ...toTarget(row.student),
        isRecurring: true,
        weekday: row.template.weekday,
        startTime: row.template.start_time,
        endTime: row.template.end_time,
        location: row.template.location,
      };
    }
    if (!row.slot) return null;
    return {
      ...toTarget(row.student),
      isRecurring: false,
      date: row.slot.slot_date,
      startTime: row.slot.start_time,
      endTime: row.slot.end_time,
      location: row.slot.location,
    };
  } catch {
    return null;
  }
}
