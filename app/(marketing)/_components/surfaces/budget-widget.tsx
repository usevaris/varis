/**
 * A desktop widget showing an agent's spend against its daily limit: Amaka's
 * side of the hero. $0.33 is the four settled calls in the transactions tile,
 * of the $10.00 a day she chose with the Standard preset.
 */
export function BudgetWidget({ className = "" }: { className?: string }) {
  return (
    <div aria-hidden className={`glass w-[220px] rounded-[26px] p-4 ${className}`}>
      <p className="flex items-center justify-between text-[12px] font-medium text-fg/60">
        <span>Invoicing agent</span>
        <span className="text-fg/40">Today</span>
      </p>
      <p className="mt-3 text-[34px] leading-none font-medium tracking-[-0.03em] tabular-nums">
        $0.33
      </p>
      <p className="mt-1.5 text-[12px] text-fg/55">spent of its $10.00 limit</p>
      <div className="mt-3.5 h-1.5 overflow-hidden rounded-full bg-fg/10">
        <div className="h-full w-[3.3%] min-w-1.5 rounded-full bg-[hsl(var(--hue-green))]" />
      </div>
    </div>
  );
}
