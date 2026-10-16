import { Bot, Box, CreditCardReader, LayoutDashboard, Landmark, Terminal } from "lucide-react";
import { getLogo } from "@/lib/brand";
import { AppWindow } from "./window";

/**
 * The Varis dashboard as a provider sees it at the end of a month: earnings,
 * the day-by-day bars, the next payout, and what each service brought in.
 * The sidebar matches the app's own (app/_shared/components/sidebar.tsx).
 *
 * Each service's earnings are its calls times its price, after the fee, and
 * they add up to the total.
 */
const NAV = [
  { label: "Dashboard", icon: LayoutDashboard, active: true },
  { label: "Services", icon: Box },
  { label: "Transactions", icon: CreditCardReader },
  { label: "Agents", icon: Bot },
  { label: "Developers", icon: Terminal },
];

const SERVICES = [
  { slug: "market-brief", price: "$0.25", calls: "2,904", earned: "$580.80" },
  { slug: "pdf-to-markdown", price: "$0.02", calls: "18,233", earned: "$291.73" },
  { slug: "fx-rates", price: "$0.01", calls: "29,180", earned: "$233.44" },
  { slug: "transcribe", price: "$0.05", calls: "4,410", earned: "$176.40" },
];

// Thirty days of earnings, rising through the month. Fixed, so the server
// and the client draw the same bars.
const DAYS = [
  14, 18, 16, 22, 25, 19, 17, 24, 28, 31, 27, 26, 33, 36, 30, 29, 38, 41, 37, 35, 44, 47, 42, 40,
  49, 53, 48, 51, 57, 60,
];

export function DashboardWindow({ className = "" }: { className?: string }) {
  const tallest = Math.max(...DAYS);
  return (
    <AppWindow
      label="The Varis dashboard: $1,282.37 earned this month across four services, paid out on November 1."
      title="Varis"
      className={className}
      bodyClassName="flex"
    >
      <div className="window-sidebar hidden w-[200px] shrink-0 flex-col px-2 py-3 md:flex">
        <span className="px-2.5 pb-4">{getLogo("sm")}</span>
        <p className="mx-1 mb-3 truncate rounded-lg bg-bg/70 px-2.5 py-2 text-[12.5px] font-medium shadow-[inset_0_0_0_0.5px_rgb(0_0_0/0.08)]">
          Northwind Labs
        </p>
        {NAV.map(({ label, icon: Icon, active }) => (
          <p
            key={label}
            className={`flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] ${active ? "bg-fg/[0.07] font-medium" : "text-fg/65"}`}
          >
            <Icon className="size-4" strokeWidth={1.75} />
            {label}
          </p>
        ))}
        <p className="mt-auto flex items-center gap-2.5 px-2.5 text-[12.5px] font-medium">
          <span className="flex size-6 items-center justify-center rounded-full bg-[hsl(var(--hue-violet))] text-[11px] text-white">
            A
          </span>
          Ada Okafor
        </p>
      </div>

      <div className="min-w-0 flex-1 px-5 py-5 sm:px-7 sm:py-6">
        <p className="text-[13px] font-medium text-fg/55">Earnings · October</p>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
          <p className="text-[clamp(2rem,4vw,2.75rem)] leading-none font-medium tracking-[-0.035em] tabular-nums">
            $1,282.37
          </p>
          <div className="flex items-center gap-3 rounded-[14px] bg-bg/70 px-3.5 py-2.5 shadow-[inset_0_0_0_0.5px_rgb(0_0_0/0.08)]">
            <Landmark className="size-4 text-fg/50" strokeWidth={1.75} />
            <span className="leading-tight">
              <span className="block text-[12.5px] font-medium">Next payout, November 1</span>
              <span className="block text-[11.5px] text-fg/50">To the account ending 4242</span>
            </span>
          </div>
        </div>

        <div className="mt-6 flex h-24 items-end gap-[3px] sm:h-28">
          {DAYS.map((value, i) => (
            <span
              key={i}
              style={{ height: `${(value / tallest) * 100}%` }}
              className={`flex-1 rounded-t-[3px] ${i === DAYS.length - 1 ? "bg-[hsl(var(--hue-blue))]" : "bg-[hsl(var(--hue-blue)/0.32)]"}`}
            />
          ))}
        </div>

        <table className="mt-6 w-full text-[12.5px]">
          <thead>
            <tr className="text-left text-[11.5px] text-fg/45">
              <th className="pb-2 font-medium">Service</th>
              <th className="pb-2 text-right font-medium">Price</th>
              <th className="hidden pb-2 text-right font-medium sm:table-cell">Calls</th>
              <th className="pb-2 text-right font-medium">Earned</th>
            </tr>
          </thead>
          <tbody>
            {SERVICES.map((service) => (
              <tr key={service.slug} className="border-t border-fg/[0.07]">
                <td className="py-2 font-mono">{service.slug}</td>
                <td className="py-2 text-right text-fg/60 tabular-nums">{service.price}</td>
                <td className="hidden py-2 text-right text-fg/60 tabular-nums sm:table-cell">
                  {service.calls}
                </td>
                <td className="py-2 text-right font-medium tabular-nums">{service.earned}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </AppWindow>
  );
}
