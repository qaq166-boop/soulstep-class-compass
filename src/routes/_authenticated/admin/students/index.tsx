import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PageHeader, TableCard } from "@/components/admin-shell";
import { EmptyState, ErrorState, LoadingRows } from "@/components/states";
import { Pill } from "@/components/status-badge";
import { StudentFormDialog } from "@/components/student-form-dialog";
import { PLAN_LABEL, periodBounds, scheduleLabel, type BillingPlan } from "@/lib/class-calendar";
import { usePeriodCounts } from "@/hooks/use-period-counts";
import { studentsQuery } from "@/lib/queries";

export const Route = createFileRoute("/_authenticated/admin/students/")({
  component: StudentsPage,
});

function StudentsPage() {
  const students = useQuery(studentsQuery());
  const [creating, setCreating] = useState(false);

  return (
    <>
      <PageHeader
        title="學生與堂數"
        description="新增學生、綁定聯絡手機並登記堂數。"
        action={
          <Button onClick={() => setCreating(true)}>
            <Plus aria-hidden />
            新增學生
          </Button>
        }
      />
      {students.isPending ? (
        <LoadingRows rows={5} />
      ) : students.isError ? (
        <ErrorState onRetry={() => void students.refetch()} />
      ) : students.data.length === 0 ? (
        <EmptyState
          title="尚未建立任何學生"
          hint="系統不會預設任何學生名單或堂數，請從第一位學生開始建立。"
          action={<Button onClick={() => setCreating(true)}>新增第一位學生</Button>}
        />
      ) : (
        <TableCard>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>姓名</TableHead>
                <TableHead>班級</TableHead>
                <TableHead>方案</TableHead>
                <TableHead>固定上課時間</TableHead>
                <TableHead className="text-right">剩餘堂數</TableHead>
                <TableHead className="text-right">已使用</TableHead>
                <TableHead>狀態</TableHead>
                <TableHead className="text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {students.data.map((student) => (
                <StudentRow key={student.id} student={student} />
              ))}
            </TableBody>
          </Table>
        </TableCard>
      )}
      <StudentFormDialog open={creating} onClose={() => setCreating(false)} />
    </>
  );
}

/**
 * One row of the student list. The 剩餘堂數 / 已使用 columns count the current billing period's
 * sessions (monthly: the single 29th–28th period containing today; quarterly: the whole quarter),
 * exactly like the student detail page, so the two pages never disagree. The remaining is capped by
 * the global balance, so it never exceeds what attendance can deduct. While the sessions load a
 * dash is shown; a failed load falls back to the stored global counters.
 */
function StudentRow({
  student,
}: {
  student: {
    id: string;
    name: string;
    class_name: string | null;
    plan: BillingPlan;
    balance: number;
    used_classes: number;
    is_active: boolean;
    schedules: { weekday: number; start_time: string; is_active: boolean }[];
  };
}) {
  const bounds = periodBounds(student.plan);
  const { counts, isError } = usePeriodCounts(
    student.id,
    student.plan,
    bounds,
    true,
    student.balance,
  );
  const remaining = isError ? student.balance : (counts?.remaining ?? null);
  const used = isError ? student.used_classes : (counts?.used ?? null);
  return (
    <TableRow>
      <TableCell className="font-medium whitespace-nowrap">{student.name}</TableCell>
      <TableCell className="whitespace-nowrap text-muted-foreground">
        {student.class_name ?? <Pill tone="warning">未設定班級</Pill>}
      </TableCell>
      <TableCell className="whitespace-nowrap">{PLAN_LABEL[student.plan]}</TableCell>
      <TableCell className="whitespace-nowrap text-muted-foreground">
        {student.schedules
          .filter((schedule) => schedule.is_active)
          .map(scheduleLabel)
          .join("、") || "—"}
      </TableCell>
      <TableCell className="text-right font-display text-lg font-semibold">
        {remaining ?? "–"}
      </TableCell>
      <TableCell className="text-right">{used ?? "–"}</TableCell>
      <TableCell>
        {student.is_active ? <Pill tone="success">啟用中</Pill> : <Pill tone="muted">已停用</Pill>}
      </TableCell>
      <TableCell className="text-right">
        <Button asChild variant="outline" size="sm">
          <Link to="/admin/students/$studentId" params={{ studentId: student.id }}>
            管理
          </Link>
        </Button>
      </TableCell>
    </TableRow>
  );
}
