import {
  Section,
  SectionError,
  StatCard,
} from "@/app/a/(users)/dashboard/_components/stat-card";
import { reportError } from "@/lib/error-reporting";
import { type AdminOverview, readAdminOverview } from "@/lib/admin/queries";

// The headline counts. Each card opens the tab with the detail behind it.

const TITLE = "Overview";
const DESCRIPTION =
  "Totals across the platform. Recent counts are rolling: the last 7 or 30 days.";

export async function OverviewPanel({ userId }: { userId: string }) {
  let overview: AdminOverview | null = null;
  try {
    overview = await readAdminOverview(userId);
  } catch (error) {
    reportError(error, { where: "admin.overview", userId });
  }

  if (!overview) {
    return (
      <Section title={TITLE} description={DESCRIPTION}>
        <SectionError>Could not load the overview.</SectionError>
      </Section>
    );
  }

  return (
    <Section title={TITLE} description={DESCRIPTION}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Users"
          value={count(overview.users_total)}
          hint={`${count(overview.signups_7d)} signed up in the last 7 days`}
          href="/a/admin/u"
        />
        <StatCard label="Active agents" value={count(overview.agents_active)} />
        <StatCard
          label="Published services"
          value={count(overview.services_published)}
          href="/a/admin/s"
        />
        <StatCard
          label="Invocations, last 30 days"
          value={count(overview.invocations_30d)}
          hint={`${count(overview.invocations_success_30d)} succeeded, ${
            count(overview.invocations_failed_30d)
          } failed`}
          href="/a/admin/i"
        />
      </div>
    </Section>
  );
}

export function count(value: number): string {
  return value.toLocaleString("en-US");
}
