import {
  Section,
  SectionError,
  StatCard,
} from "@/app/(protected)/dashboard/_components/stat-card";
import { NoteCard } from "@/app/_shared/components/note-card";
import { reportError } from "@/lib/error-reporting";
import { type AdminOverview, readAdminOverview } from "@/lib/admin/queries";
import { formatCredits } from "@/lib/money";

const TITLE = "Overview";
const DESCRIPTION = "Totals across the platform. Recent counts are rolling: the last 7 or 30 days.";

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
      {overview.topups_by_others > 0 && (
        <NoteCard>
          <p className="text-sm font-medium">
            Booking unspent credits is now blocking
          </p>
          <p className="text-xs text-fg/70">
            Someone other than you has topped up. Ask an accountant how to
            book unspent credits, the open decision in{" "}
            <code className="font-mono">.docs/project.md</code>.
          </p>
        </NoteCard>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard
          label="Users"
          value={count(overview.users_total)}
          hint={`${count(overview.signups_7d)} signed up in the last 7 days`}
        />
        <StatCard
          label="Waitlist"
          value={count(overview.waitlist_total)}
          hint={`${count(overview.waitlist_7d)} joined in the last 7 days`}
        />
        <StatCard label="Active agents" value={count(overview.agents_active)} />
        <StatCard
          label="Published services"
          value={count(overview.services_published)}
        />
        <StatCard
          label="Invocations, last 30 days"
          value={count(overview.invocations_30d)}
          hint={`${count(overview.invocations_success_30d)} succeeded, ${count(overview.invocations_failed_30d)} failed`}
        />
        <StatCard
          label="Top-ups by others"
          value={count(overview.topups_by_others)}
          hint={`${formatCredits(overview.topups_by_others_credits)} in credits, all time`}
        />
      </div>
    </Section>
  );
}

function count(value: number): string {
  return value.toLocaleString("en-US");
}
