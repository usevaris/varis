import {
  Section,
  SectionError,
} from "@/app/(protected)/dashboard/_components/stat-card";
import { reportError } from "@/lib/error-reporting";
import { barWidthPercent } from "@/lib/admin/metrics";
import { readSignupsByWeek, type SignupsWeek } from "@/lib/admin/queries";
import { BucketTable } from "./bucket-table";

const TITLE = "Sign-ups by week";

export async function SignupsPanel({
  userId,
  weeks,
}: {
  userId: string;
  weeks: number;
}) {
  const description = `Per UTC week starting Monday, the last ${weeks} weeks, newest first.`;

  let rows: SignupsWeek[] | null = null;
  try {
    rows = await readSignupsByWeek(userId, weeks);
  } catch (error) {
    reportError(error, { where: "admin.signups_by_week", userId });
  }

  if (!rows) {
    return (
      <Section title={TITLE} description={description}>
        <SectionError>Could not load sign-ups.</SectionError>
      </Section>
    );
  }

  const max = Math.max(0, ...rows.map((row) => row.signups));

  return (
    <Section title={TITLE} description={description}>
      <BucketTable
        labelHeader="Week of (UTC)"
        barHeader="Sign-ups"
        headers={["Sign-ups", "Waitlist joins"]}
        rows={rows.map((row) => ({
          key: row.week_start,
          label: row.week_start,
          barPercent: barWidthPercent(row.signups, max),
          cells: [row.signups, row.waitlist_joins],
        }))}
      />
    </Section>
  );
}
