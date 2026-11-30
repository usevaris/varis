import {
  Section,
  SectionError,
} from "@/app/a/(users)/dashboard/_components/stat-card";
import { reportError } from "@/lib/error-reporting";
import { readTopServices, type TopService } from "@/lib/admin/queries";
import { TopServicesTable } from "./top-services-table";

const TITLE = "Top services";
const LIMIT = 20;

export async function TopServicesPanel({
  userId,
  days,
}: {
  userId: string;
  days: number;
}) {
  const description =
    `The ${LIMIT} most-called services in the last ${days} days. Consumers are calling owners other than the provider; spend is settled and unreversed.`;

  let rows: TopService[] | null = null;
  try {
    rows = await readTopServices(userId, days, LIMIT);
  } catch (error) {
    reportError(error, { where: "admin.top_services", userId });
  }

  if (!rows) {
    return (
      <Section title={TITLE} description={description}>
        <SectionError>Could not load top services.</SectionError>
      </Section>
    );
  }

  return (
    <Section title={TITLE} description={description}>
      <TopServicesTable rows={rows} />
    </Section>
  );
}
