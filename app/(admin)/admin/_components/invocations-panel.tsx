import {
  Section,
  SectionError,
} from "@/app/(protected)/dashboard/_components/stat-card";
import { reportError } from "@/lib/error-reporting";
import { barWidthPercent } from "@/lib/admin/metrics";
import { type InvocationsDay, readInvocationsByDay } from "@/lib/admin/queries";
import { BucketTable } from "./bucket-table";

const TITLE = "Invocations";

export async function InvocationsPanel({
  userId,
  days,
}: {
  userId: string;
  days: number;
}) {
  const description = `Per UTC day, the last ${days} days, newest first.`;

  let rows: InvocationsDay[] | null = null;
  try {
    rows = await readInvocationsByDay(userId, days);
  } catch (error) {
    reportError(error, { where: "admin.invocations_by_day", userId });
  }

  if (!rows) {
    return (
      <Section title={TITLE} description={description}>
        <SectionError>Could not load invocations.</SectionError>
      </Section>
    );
  }

  const max = Math.max(0, ...rows.map((row) => row.total));

  return (
    <Section title={TITLE} description={description}>
      <BucketTable
        labelHeader="Day (UTC)"
        barHeader="Calls"
        headers={[
          "Total",
          "Success",
          "Failed",
          "Processing",
          "Provider error",
          "Timeout",
          "Schema",
          "Gateway",
          "Stopped reporting",
          "Deadline",
          "Too large",
        ]}
        rows={rows.map((row) => ({
          key: row.day,
          label: row.day,
          barPercent: barWidthPercent(row.total, max),
          cells: [
            row.total,
            row.success,
            row.failed,
            row.processing,
            row.provider_error,
            row.timeout,
            row.schema_violation,
            row.gateway_error,
            row.provider_stopped_reporting,
            row.deadline_exceeded,
            row.output_too_large,
          ],
        }))}
      />
    </Section>
  );
}
