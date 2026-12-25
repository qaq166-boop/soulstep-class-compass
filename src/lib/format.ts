import type { Database } from "@/integrations/supabase/types";

type Enums = Database["public"]["Enums"];

/** Taiwan mobile number -> digits with country code (886912345678), the form the database stores. */
export function normalizeTaiwanMobile(input: string): string | null {
  const compact = input.replace(/[\s\-()]/g, "");
  if (!/^\+?\d+$/.test(compact)) return null;
  const digits = compact.replace(/^\+/, "");
  if (/^09\d{8}$/.test(digits)) return `886${digits.slice(1)}`;
  if (/^8869\d{8}$/.test(digits)) return digits;
  return null;
}

export function displayPhone(stored: string | null | undefined): string {
  if (!stored) return "";
  const digits = stored.replace(/\D/g, "");
  if (/^8869\d{8}$/.test(digits)) {
    const local = `0${digits.slice(3)}`;
    return `${local.slice(0, 4)}-${local.slice(4, 7)}-${local.slice(7)}`;
  }
  return stored;
}

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

export function formatSlotDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  if (!y || !m || !d) return date;
  const weekday = WEEKDAYS[new Date(y, m - 1, d).getDay()] ?? "";
  return `${y}/${m}/${d}（${weekday}）`;
}

export const hm = (time: string) => time.slice(0, 5);

export function formatSlot(slot: { slot_date: string; start_time: string; end_time: string }) {
  return `${formatSlotDate(slot.slot_date)} ${hm(slot.start_time)}–${hm(slot.end_time)}`;
}

export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat("zh-TW", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}

export function todayInTaipei(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei" }).format(new Date());
}

/** A real calendar date written as YYYY-MM-DD: the shape and the day itself must both be valid. */
export function isValidDateString(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  // Date.UTC maps years 0–99 to 1900–1999, so build in a leap year and set the year explicitly.
  const date = new Date(Date.UTC(2000, month - 1, day));
  date.setUTCFullYear(year);
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

export const BOOKING_STATUS_LABEL: Record<Enums["booking_status"], string> = {
  pending: "待審核",
  approved: "已核准",
  rejected: "未核准",
  completed: "已完成",
  cancelled: "已取消",
  no_show: "未到",
};

export const SLOT_STATUS_LABEL: Record<Enums["slot_status"], string> = {
  open: "開放預約",
  closed: "停止預約",
  cancelled: "已取消",
};

/** The label a slot shows in the admin: a stored-open slot is shown as full once every seat is booked. */
export type SlotDisplayStatus = Enums["slot_status"] | "full";

export const SLOT_DISPLAY_LABEL: Record<SlotDisplayStatus, string> = {
  ...SLOT_STATUS_LABEL,
  full: "已額滿",
};

/** A slot stored as open is shown as full once every seat is booked; closed/cancelled keep their stored label. */
export function slotDisplayStatus(slot: {
  status: Enums["slot_status"];
  booked_count: number;
  capacity: number;
}): SlotDisplayStatus {
  if (slot.status === "open" && slot.booked_count >= slot.capacity) return "full";
  return slot.status;
}

export const TXN_TYPE_LABEL: Record<Enums["balance_txn_type"], string> = {
  add: "增加堂數",
  regular_deduction: "一般課程扣堂",
  makeup_completed: "補課完成",
  manual_adjustment: "人工調整",
  reversal: "撤銷／退回",
  no_show: "補課未到",
  cancellation: "取消預約",
  period_renewal: "新期更新",
};

export function signed(amount: number): string {
  if (amount > 0) return `+${amount}`;
  return String(amount);
}
