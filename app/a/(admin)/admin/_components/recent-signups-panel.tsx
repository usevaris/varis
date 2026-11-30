import {
  Section,
  SectionError,
} from "@/app/a/(users)/dashboard/_components/stat-card";
import { reportError } from "@/lib/error-reporting";
import { readRecentSignups, type RecentSignup } from "@/lib/admin/queries";
import { RecentSignupsTable } from "./recent-signups-table";

const TITLE = "Recent sign-ups";

export async function RecentSignupsPanel({
  userId,
  limit,
}: {
  userId: string;
  limit: number;
}) {
  const description =
    `The newest ${limit}, with what their owner has done. Spent is settled and unreversed.`;

  let rows: RecentSignup[] | null = null;
  try {
    rows = await readRecentSignups(userId, limit);
  } catch (error) {
    reportError(error, { where: "admin.recent_signups", userId });
  }

  if (!rows) {
    return (
      <Section title={TITLE} description={description}>
        <SectionError>Could not load recent sign-ups.</SectionError>
      </Section>
    );
  }

  return (
    <Section title={TITLE} description={description}>
      <RecentSignupsTable rows={rows} />
    </Section>
  );
}
