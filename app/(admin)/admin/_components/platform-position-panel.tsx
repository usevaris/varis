import {
  Section,
  SectionError,
  StatCard,
} from "@/app/(protected)/dashboard/_components/stat-card";
import { reportError } from "@/lib/error-reporting";
import { type PlatformPosition, readPlatformPosition } from "@/lib/admin/queries";
import { centsToCredits, formatCredits } from "@/lib/money";

// platform_position against the Stripe balance right now. Withdrawable leads:
// it is the one figure you act on.

const TITLE = "Platform position";
const DESCRIPTION =
  "Against the Stripe balance right now. Every rounding favours customers and providers.";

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
          value={dollars(position.withdrawable_cents)}
          hint="Unwithdrawn fees, never more than equity"
          emphasis
        />
        <StatCard
          label="Equity"
          value={
            <span className={position.equity_cents < 0 ? "text-danger" : undefined}>
              {dollars(position.equity_cents)}
            </span>
          }
          hint="Stripe balance less liabilities. Below zero, owed money is missing."
        />
        <StatCard
          label="Fees earned"
          value={dollars(position.fees_earned_cents)}
          hint="Settled, unreversed"
        />
        <StatCard
          label="Withdrawn"
          value={dollars(position.withdrawn_cents)}
          hint="Paid to the Ojehs bank account"
        />
        <StatCard
          label="Liabilities"
          value={dollars(position.liabilities_cents)}
          hint="Customer credits and provider earnings"
        />
        <StatCard
          label="Customer credits"
          value={dollars(position.customer_credits_cents)}
          hint="Unspent, owed to customers"
        />
        <StatCard
          label="Provider earnings"
          value={dollars(position.provider_earnings_cents)}
          hint="Accrued, not yet paid out"
        />
      </div>
    </Section>
  );
}

function dollars(cents: number): string {
  return formatCredits(centsToCredits(cents));
}
