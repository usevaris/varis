import {
  Section,
  SectionError,
  StatCard,
} from "@/app/a/(users)/dashboard/_components/stat-card";
import { reportError } from "@/lib/error-reporting";
import {
  INDEPENDENT_SERVICES_TARGET,
  OUTSIDE_SPENDERS_TARGET,
  type ProofPointProgress,
  proofPointProgress,
  SELF_SERVE_PUBLISHES_TARGET,
} from "@/lib/admin/metrics";
import { type AdminOverview, readAdminOverview } from "@/lib/admin/queries";
import { formatCredits } from "@/lib/money";

// What the next stretch has to prove, from .docs/project.md. Your own owners
// never count: calling your own services proves nothing.

const TITLE = "Proof points";
const DESCRIPTION =
  "All time. Owners with a platform admin as a member are left out.";

export async function ProofPointsPanel({ userId }: { userId: string }) {
  let overview: AdminOverview | null = null;
  try {
    overview = await readAdminOverview(userId);
  } catch (error) {
    reportError(error, { where: "admin.proof_points", userId });
  }

  if (!overview) {
    return (
      <Section title={TITLE} description={DESCRIPTION}>
        <SectionError>Could not load the proof points.</SectionError>
      </Section>
    );
  }

  return (
    <Section title={TITLE} description={DESCRIPTION}>
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard
          label="Outside spenders"
          value={
            <ProofPointValue
              progress={proofPointProgress(
                overview.outside_spenders,
                OUTSIDE_SPENDERS_TARGET,
              )}
            />
          }
          hint={`${
            formatCredits(overview.outside_spend_credits)
          } settled and unreversed, spent by owners who have never published a service. ${
            formatCredits(overview.outside_paid_spend_credits)
          } of it beyond their grants.`}
        />
        <StatCard
          label="Independent services"
          value={
            <ProofPointValue
              progress={proofPointProgress(
                overview.independent_services,
                INDEPENDENT_SERVICES_TARGET,
              )}
            />
          }
          hint="Published services, not yours, with a successful call from another owner."
        />
        <StatCard
          label="Self-serve publishes"
          value={
            <ProofPointValue
              progress={proofPointProgress(
                overview.self_serve_publishes,
                SELF_SERVE_PUBLISHES_TARGET,
              )}
            />
          }
          hint="Services published by someone who isn't a platform admin."
        />
      </div>
    </Section>
  );
}

/** The brand colour only once the target is met. */
function ProofPointValue({ progress }: { progress: ProofPointProgress }) {
  return (
    <>
      <span className={progress.met ? "text-brand" : undefined}>
        {progress.value.toLocaleString("en-US")}
      </span>{" "}
      <span className="text-sm font-normal text-fg/60">
        of {progress.target.toLocaleString("en-US")}
      </span>
    </>
  );
}
