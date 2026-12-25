import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { CalendarPlus, ChevronRight, MapPin } from "lucide-react";
import type { Database } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { BookingStatusBadge, Pill } from "@/components/status-badge";
import { EmptyState } from "@/components/states";
import { PLAN_SUMMARY, periodEnd, type BillingPlan } from "@/lib/class-calendar";
import { formatSlot, formatSlotDate } from "@/lib/format";

export type HomeStudent = {
  id: string;
  name: string;
  class_name: string | null;
  is_active: boolean;
  plan: BillingPlan;
  balance: number;
  used_classes: number;
};

export type HomeBooking = {
  id: string;
  status: Database["public"]["Enums"]["booking_status"];
  parent_note: string | null;
  admin_note: string | null;
  student: { id: string; name: string } | null;
  slot: { slot_date: string; start_time: string; end_time: string; location: string | null } | null;
  makeup_for?: { class_date: string } | null;
};

type Props = {
  students: HomeStudent[];
  bookings: HomeBooking[];
  /** Demo pages show the layout only: no links into signed-in pages and no actions. */
  demo?: boolean;
  onCancel?: (booking: HomeBooking) => void;
  /** The class calendar, shown between the student cards and the makeup requests. */
  calendar?: ReactNode;
};

export function ParentHomeView({ students, bookings, demo = false, onCancel, calendar }: Props) {
  return (
    <div className="space-y-8">
      <section aria-labelledby="children-heading" className="space-y-4">
        <h1 id="children-heading" className="font-display text-2xl font-semibold">
          我的課堂
        </h1>
        {students.map((student) => (
          <article key={student.id} className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 px-5 pt-5">
              <div className="min-w-0">
                <h2 className="truncate text-lg font-semibold">{student.name}</h2>
                <p className="truncate text-sm text-muted-foreground">{student.class_name ?? "尚未設定班級"}</p>
                <p className="mt-1 text-sm">
                  {PLAN_SUMMARY[student.plan]}
                  <span className="text-muted-foreground">・本期到 {formatSlotDate(periodEnd(student.plan))}</span>
                </p>
              </div>
              <div className="flex shrink-0 gap-1.5">
                {demo ? <Pill tone="warning">示範資料</Pill> : null}
                {!student.is_active ? <Pill tone="muted">已停用</Pill> : null}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 px-5 py-5">
              <div className="rounded-xl bg-brand-soft px-4 py-3">
                <p className="text-sm text-brand-ink">剩餘堂數</p>
                <p className="mt-1 font-display text-5xl font-semibold leading-none text-brand-ink">
                  {student.balance}
                  <span className="ml-1 text-base font-normal">堂</span>
                </p>
              </div>
              <div className="rounded-xl bg-muted px-4 py-3">
                <p className="text-sm text-muted-foreground">已使用堂數</p>
                <p className="mt-1 font-display text-5xl font-semibold leading-none text-foreground">
                  {student.used_classes}
                  <span className="ml-1 text-base font-normal">堂</span>
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 border-t border-border bg-secondary/50 px-5 py-4">
              {demo || !student.is_active ? (
                <Button disabled className="h-11">
                  <CalendarPlus aria-hidden />
                  預約補課
                </Button>
              ) : (
                <Button asChild className="h-11 bg-brand text-brand-foreground hover:bg-brand/90">
                  <Link to="/book" search={{ student: student.id }}>
                    <CalendarPlus aria-hidden />
                    預約補課
                  </Link>
                </Button>
              )}
              {demo ? (
                <Button variant="outline" disabled className="h-11">
                  課堂紀錄
                </Button>
              ) : (
                <Button asChild variant="outline" className="h-11">
                  <Link to="/children/$studentId" params={{ studentId: student.id }}>
                    課堂紀錄
                    <ChevronRight aria-hidden />
                  </Link>
                </Button>
              )}
            </div>
          </article>
        ))}
      </section>

      {calendar}

      <section aria-labelledby="bookings-heading" className="space-y-3">
        <h2 id="bookings-heading" className="font-display text-xl font-semibold">
          補課申請
        </h2>
        {bookings.length === 0 ? (
          <EmptyState title="目前沒有補課申請" hint="按下卡片上的「預約補課」，就能查看開放的時段並送出申請。" />
        ) : (
          <ul className="space-y-3">
            {bookings.map((booking) => (
              <li key={booking.id} className="rounded-xl border border-border bg-card px-4 py-3">
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                  <div className="min-w-0">
                    <p className="font-medium">{booking.student?.name ?? "學生"}</p>
                    <p className="text-sm text-foreground">{booking.slot ? formatSlot(booking.slot) : "時段資料已不存在"}</p>
                    {booking.makeup_for ? (
                      <p className="text-sm text-muted-foreground">補 {formatSlotDate(booking.makeup_for.class_date)} 請假的課</p>
                    ) : null}
                    {booking.slot?.location ? (
                      <p className="mt-0.5 flex items-center gap-1 text-sm text-muted-foreground">
                        <MapPin className="size-3.5 shrink-0" aria-hidden />
                        <span className="truncate">{booking.slot.location}</span>
                      </p>
                    ) : null}
                  </div>
                  <BookingStatusBadge status={booking.status} />
                </div>
                {booking.admin_note ? (
                  <p className="mt-2 rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">老師回覆：{booking.admin_note}</p>
                ) : null}
                {!demo && onCancel && (booking.status === "pending" || booking.status === "approved") ? (
                  <div className="mt-3 flex justify-end">
                    <Button variant="outline" size="sm" onClick={() => onCancel(booking)}>
                      取消預約
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
