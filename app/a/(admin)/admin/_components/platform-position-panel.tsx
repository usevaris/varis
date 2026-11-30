import {
  Section,
  SectionError,
  StatCard,
} from "@/app/a/(users)/dashboard/_components/stat-card";
import { reportError } from "@/lib/error-reporting";
import {
  type PlatformPosition,
  readPlatformPosition,
} from "@/lib/admin/queries";
import { formatCredits } from "@/lib/money";

// platform_position against the Stripe balance right now. Withdrawable leads:
// it is the one figure you act on.

const TITLE = "Platform position";
const DESCRIPTION =
  "Against the Stripe balance right now, exact to the credit.";

export async function PlatformPositionPanel({ userId }: { userId: string }) {
  let position: PlatformPosition | null = null;
  try {
    position = await readPlatformPosition(userId);
  } catch (error) {
    reportError(error, { where: "admin.platform_position", userId });
  }

  if (!position) {
    return (
      <Section title={TITLE} description={DESCRIPTION}>
        <SectionError>Could not load the platform position.</SectionError>
      </Section>
    );
  }

  return (
    <Section title={TITLE} description={DESCRIPTION}>
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard
          label="Withdrawable"
          value={formatCredits(position.withdrawable_credits)}
          hint="Unwithdrawn fees, never more than equity"
          emphasis
        />
        <StatCard
          label="Equity"
          value={
            <span
              className={position.equity_credits < 0
                ? "text-danger"
                : undefined}
            >
              {formatCredits(position.equity_credits)}
            </span>
          }
          hint="Stripe balance less liabilities. Below zero, owed money is missing."
        />
        <StatCard
          label="Fees earned"
          value={formatCredits(position.fees_earned_credits)}
          hint="Settled, unreversed"
        />
        <StatCard
          label="Withdrawn"
          value={formatCredits(position.withdrawn_credits)}
          hint="Paid to the Ojehs bank account"
        />
        <StatCard
          label="Liabilities"
          value={formatCredits(position.liabilities_credits)}
          hint="Customer credits and provider earnings"
        />
        <StatCard
          label="Customer credits"
          value={formatCredits(position.customer_credits)}
          hint="Unspent, owed to customers"
        />
        <StatCard
          label="Provider earnings"
          value={formatCredits(position.provider_earnings_credits)}
          hint="Accrued, not yet paid out"
        />
      </div>
    </Section>
  );
}
