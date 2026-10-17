import { Bot, Box, CreditCardReader, LayoutDashboard, Plus, Terminal } from "lucide-react";
import { Screen } from "./screen";

/**
 * The Varis dashboard as Sentinel Labs sees it: the provider of
 * security-review, the service the hero's agent buys. It mirrors the real dashboard
 * (app/(protected)/dashboard and app/_shared/components/sidebar.tsx): the
 * same shell, sidebar, stat cards, labels, and activity rows, with the
 * website's glass in place of flat white.
 *
 * Times are 24-hour, as formatDateTime writes them for a reader whose locale
 * uses the 24-hour clock; the first row is Jordan's review settling.
 * Amounts are formatted the way formatCredits writes them: an earning from a
 * 40-cent call is +$0.32, after the fee. 27,013 reviews at $0.32 is the
 * $8,644.16 accrued.
 */
const NAV = [
  { label: "Dashboard", icon: LayoutDashboard, active: true },
  { label: "Services", icon: Box },
  { label: "Transactions", icon: CreditCardReader },
  { label: "Agents", icon: Bot },
  { label: "Developers", icon: Terminal },
];

const ACTIVITY = [
  { label: "Earned from Security review", time: "Oct 17, 14:40:19", amount: "+$0.32" },
  { label: "Earned from Security review", time: "Oct 17, 14:40:03", amount: "+$0.32" },
  { label: "Earned from Secrets scan", time: "Oct 17, 14:39:51", amount: "+$0.08" },
  { label: "Earned from Security review", time: "Oct 17, 14:39:38", amount: "+$0.32" },
];

export function DashboardWindow({ className = "" }: { className?: string }) {
  return (
    <Screen
      label="The Varis dashboard for Sentinel Labs: $8,644.16 in earnings, paid out monthly, from 6,318 calls in the last seven days."
      className={className}
    >
      <div className="h-full p-2 text-[14px]">
        <div className="flex h-full rounded-2xl bg-bg/75 shadow-lg">
          <Sidebar />
          <main className="min-w-0 flex-1 px-6">
            <h1 className="pt-3 pb-1 text-lg font-semibold">Dashboard</h1>
            <div className="flex flex-col gap-9 pt-4">
              <div className="grid grid-cols-2 gap-4">
                <StatCard
                  label="Available credits"
                  value="$112.50"
                  hint="Spendable now"
                  emphasis
                  action={
                    <span className="-mt-1 -mr-1 inline-flex items-center gap-1.5 rounded-full border border-[hsl(var(--hue-violet)/0.45)] bg-fg/[0.02] py-1.5 pr-3 pl-2.5 text-xs font-medium">
                      <Plus className="size-3.5" />
                      Top up
                    </span>
                  }
                />
                <StatCard
                  label="Earnings"
                  value="$8,644.16"
                  hint="Paid out monthly"
                  emphasis
                  action={
                    <span className="rounded-full bg-emerald-500/12 px-2 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                      Verified
                    </span>
                  }
                />
              </div>

              <section className="flex flex-col gap-3">
                <h2 className="text-sm font-semibold">Your services (last 7 days)</h2>
                <div className="grid grid-cols-4 gap-4">
                  <StatCard label="Accrued earnings" value="$8,644.16" hint="Paid out monthly." />
                  <StatCard label="Published services" value="2" />
                  <StatCard label="Invocations" value="6,318" />
                  <StatCard label="Success rate" value="99.8%" hint="6,305 succeeded, 13 failed." />
                </div>
              </section>

              <section className="flex flex-col gap-3">
                <h2 className="text-sm font-semibold">Recent activity</h2>
                <div className="divide-y divide-fg/5 overflow-hidden rounded-2xl border border-fg/8">
                  {ACTIVITY.map((row) => (
                    <div key={row.time} className="flex items-center gap-2 px-4 py-3">
                      <span className="size-2 rounded-full bg-emerald-500" />
                      <p className="min-w-0 flex-1 text-sm">
                        <span>{row.label}</span>
                        <span className="ml-3 text-fg/60">{row.time}</span>
                      </p>
                      <p className="w-24 shrink-0 text-right text-sm tabular-nums">{row.amount}</p>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          </main>
        </div>
      </div>
    </Screen>
  );
}

function Sidebar() {
  return (
    <div className="h-full p-1">
      <aside className="window-sidebar flex h-full w-60 shrink-0 flex-col gap-3 rounded-xl border border-fg/8 p-0.5">
        <div className="flex items-center gap-2.5 px-2 py-2">
          <span className="flex size-6 items-center justify-center rounded-lg bg-fg/10 text-sm font-semibold text-fg/60">
            S
          </span>
          <span className="text-sm font-medium">Sentinel Labs</span>
        </div>
        <div className="flex flex-1 flex-col gap-0.5 px-2">
          {NAV.map(({ label, icon: Icon, active }) => (
            <p
              key={label}
              className={`flex items-center gap-2.5 py-2 text-sm ${active ? "border-l-4 border-blue-500 bg-blue-500/5 px-2" : "px-3"}`}
            >
              <Icon className="size-4 text-fg/60" />
              {label}
            </p>
          ))}
        </div>
        <p className="flex items-center gap-3 px-2 pb-2 text-sm font-medium">
          <span className="flex size-8 items-center justify-center rounded-full bg-[hsl(var(--hue-violet))] text-[13px] text-white">
            S
          </span>
          Sam Porter
        </p>
      </aside>
    </div>
  );
}

/** The dashboard's StatCard, as app/(protected)/dashboard/_components/stat-card.tsx draws it. */
function StatCard({
  label,
  value,
  hint,
  action,
  emphasis = false,
}: {
  label: string;
  value: string;
  hint?: string;
  action?: React.ReactNode;
  emphasis?: boolean;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 rounded-2xl border border-fg/8 bg-bg/40 p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs text-fg/60">{label}</p>
        {action}
      </div>
      <p className={`tabular-nums ${emphasis ? "text-3xl font-semibold" : "text-xl font-medium"}`}>
        {value}
      </p>
      {hint && <p className="text-xs text-fg/60">{hint}</p>}
    </div>
  );
}
