import {
  Section,
  SectionError,
  StatCard,
} from "@/app/a/(users)/dashboard/_components/stat-card";
import { NoteCard } from "@/app/_shared/components/note-card";
import { reportError } from "@/lib/error-reporting";
import { type AdminOverview, readAdminOverview } from "@/lib/admin/queries";
import { formatCredits } from "@/lib/money";
import { count } from "./overview-panel";

const TITLE = "Top-ups";
const DESCRIPTION =
  "Settled, all time. Others means owners without a platform admin as a member.";

export async function TopupsPanel({ userId }: { userId: string }) {
  let overview: AdminOverview | null = null;
  try {
    overview = await readAdminOverview(userId);
  } catch (error) {
    reportError(error, { where: "admin.topups", userId });
  }

  if (!overview) {
    return (
      <Section title={TITLE} description={DESCRIPTION}>
        <SectionError>Could not load top-ups.</SectionError>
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
            Someone other than you has topped up. Ask an accountant how to book
            unspent credits, the open decision in{" "}
            <code className="font-mono">.docs/project.md</code>.
          </p>
        </NoteCard>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <StatCard
          label="All top-ups"
          value={formatCredits(overview.topups_total_credits)}
          hint={`${count(overview.topups_total)} top-ups`}
        />
        <StatCard
          label="Top-ups by others"
          value={formatCredits(overview.topups_by_others_credits)}
          hint={`${count(overview.topups_by_others)} top-ups`}
        />
      </div>
    </Section>
  );
}
