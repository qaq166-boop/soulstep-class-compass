import type { Database } from "@/integrations/supabase/types";
import { BOOKING_STATUS_LABEL, SLOT_DISPLAY_LABEL, type SlotDisplayStatus } from "@/lib/format";
import { cn } from "@/lib/utils";

type Enums = Database["public"]["Enums"];

const base = "inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap";

const BOOKING_TONE: Record<Enums["booking_status"], string> = {
  pending: "bg-warning text-warning-ink",
  approved: "bg-success text-success-ink",
  rejected: "bg-danger-soft text-danger-ink",
  completed: "bg-primary text-primary-foreground",
  cancelled: "bg-muted text-muted-foreground",
  no_show: "bg-danger-soft text-danger-ink",
};

const SLOT_TONE: Record<SlotDisplayStatus, string> = {
  open: "bg-success text-success-ink",
  closed: "bg-warning text-warning-ink",
  cancelled: "bg-muted text-muted-foreground",
  full: "bg-muted text-muted-foreground",
};

export function BookingStatusBadge({ status }: { status: Enums["booking_status"] }) {
  return <span className={cn(base, BOOKING_TONE[status])}>{BOOKING_STATUS_LABEL[status]}</span>;
}

export function SlotStatusBadge({ status }: { status: SlotDisplayStatus }) {
  return <span className={cn(base, SLOT_TONE[status])}>{SLOT_DISPLAY_LABEL[status]}</span>;
}

export function Pill({ tone, children }: { tone: "success" | "warning" | "muted" | "brand"; children: React.ReactNode }) {
  const tones = {
    success: "bg-success text-success-ink",
    warning: "bg-warning text-warning-ink",
    muted: "bg-muted text-muted-foreground",
    brand: "bg-brand-soft text-brand-ink",
  };
  return <span className={cn(base, tones[tone])}>{children}</span>;
}
