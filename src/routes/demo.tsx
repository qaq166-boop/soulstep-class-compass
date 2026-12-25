import { createFileRoute } from "@tanstack/react-router";
import { DemoBanner } from "@/components/brand";
import { ParentHomeView, type HomeBooking, type HomeStudent } from "@/components/parent-home-view";
import { ParentShell } from "@/components/parent-shell";

export const Route = createFileRoute("/demo")({
  head: () => ({
    meta: [
      { title: "示範畫面｜靈魂所在家長補課管理" },
      { name: "description", content: "以虛構的示範資料預覽家長／學員登入後看到的畫面。" },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "示範畫面｜靈魂所在家長補課管理" },
      { property: "og:description", content: "以虛構的示範資料預覽家長／學員畫面。" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: DemoPage,
});

// Fictional sample rows for this page only. They are never written to the database.
const demoStudents: HomeStudent[] = [
  { id: "demo-1", name: "示範學生 A", class_name: "示範班級・週六兒童 Hip Hop", is_active: true, plan: "monthly" as const, balance: 6, used_classes: 4 },
  { id: "demo-2", name: "示範學生 B", class_name: "示範班級・週三 Popping 基礎", is_active: true, plan: "monthly" as const, balance: 2, used_classes: 8 },
];

const demoBookings: HomeBooking[] = [
  {
    id: "demo-b1",
    status: "pending",
    parent_note: null,
    admin_note: null,
    student: { id: "demo-1", name: "示範學生 A" },
    slot: { slot_date: "2030-01-12", start_time: "14:00:00", end_time: "15:00:00", location: "示範地點・A 教室" },
  },
  {
    id: "demo-b2",
    status: "approved",
    parent_note: null,
    admin_note: "示範回覆：請提早十分鐘到教室暖身。",
    student: { id: "demo-2", name: "示範學生 B" },
    slot: { slot_date: "2030-01-09", start_time: "18:30:00", end_time: "19:30:00", location: "示範地點・B 教室" },
  },
  {
    id: "demo-b3",
    status: "completed",
    parent_note: null,
    admin_note: null,
    student: { id: "demo-1", name: "示範學生 A" },
    slot: { slot_date: "2029-12-22", start_time: "14:00:00", end_time: "15:00:00", location: "示範地點・A 教室" },
  },
];

function DemoPage() {
  return (
    <>
      <DemoBanner>示範畫面：以下姓名、堂數與時段皆為虛構，不是任何真實學生的資料，也無法操作。</DemoBanner>
      <ParentShell demo>
        <ParentHomeView students={demoStudents} bookings={demoBookings} demo />
      </ParentShell>
    </>
  );
}
