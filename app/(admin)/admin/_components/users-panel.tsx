import {
  Section,
  SectionError,
  StatCard,
} from "@/app/(protected)/dashboard/_components/stat-card";
import { reportError } from "@/lib/error-reporting";
import { type AdminOverview, readAdminOverview } from "@/lib/admin/queries";
import { count } from "./overview-panel";

const TITLE = "Users";
const DESCRIPTION = "Everyone who has signed up. Recent is the last 7 days, rolling.";

export async function UsersPanel({ userId }: { userId: string }) {
  let overview: AdminOverview | null = null;
  try {
    overview = await readAdminOverview(userId);
  } catch (error) {
    reportError(error, { where: "admin.users", userId });
  }

  if (!overview) {
    return (
      <Section title={TITLE} description={DESCRIPTION}>
        <SectionError>Could not load users.</SectionError>
      </Section>
    );
  }

  return (
    <Section title={TITLE} description={DESCRIPTION}>
      <div className="grid gap-3 sm:grid-cols-2">
        <StatCard label="Users" value={count(overview.users_total)} />
        <StatCard
          label="Signed up, last 7 days"
          value={count(overview.signups_7d)}
        />
      </div>
    </Section>
  );
}
