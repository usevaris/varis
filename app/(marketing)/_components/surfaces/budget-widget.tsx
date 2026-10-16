/**
 * A desktop widget showing an agent's spend against its daily limit: Jordan's
 * side of the hero. $1.65 is the four settled calls in the transactions tile,
 * of the $50.00 a day Jordan chose with the Heavy preset on the consent
 * sheet: a 90-cent GPU run is over the Standard preset's 50 cents a call.
 */
export function BudgetWidget({ className = "" }: { className?: string }) {
  return (
    <div aria-hidden className={`glass w-[220px] rounded-[26px] p-4 ${className}`}>
      <p className="flex items-center justify-between text-[12px] font-medium text-fg/60">
        <span>Release agent</span>
        <span className="text-fg/40">Today</span>
      </p>
      <p className="mt-3 text-[34px] leading-none font-medium tracking-[-0.03em] tabular-nums">
        $1.65
      </p>
      <p className="mt-1.5 text-[12px] text-fg/55">spent of its $50.00 limit</p>
      <div className="mt-3.5 h-1.5 overflow-hidden rounded-full bg-fg/10">
        <div className="h-full w-[3.3%] min-w-1.5 rounded-full bg-[hsl(var(--hue-green))]" />
      </div>
    </div>
  );
}
