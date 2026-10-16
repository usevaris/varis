import { AlertTriangle, BookOpen, Cpu } from "lucide-react";

/**
 * The pictures in the "what agents buy" tiles: the four things Brightline's
 * release agent bought before shipping v2.3 (see assistant-window.tsx). All
 * decorative; each tile's text says what it shows.
 *
 * Every call here finishes well inside the gateway's 30-second limit
 * (PROVIDER_TIMEOUT_MS in app/api/v1/invoke/_lib/provider.ts).
 */

/* -------------------------------------------------------------------------- */
/* Delegated inference: a security model's findings                           */
/* -------------------------------------------------------------------------- */

const FINDINGS = [
  {
    severity: "High",
    title: "Upload route trusts the client's Content-Type",
    where: "app/api/upload/route.ts:27",
    fix: "Sniff the file's bytes before storing it.",
  },
  {
    severity: "Low",
    title: "Session cookie set without SameSite",
    where: "lib/auth/session.ts:58",
    fix: "Add SameSite=Lax.",
  },
];

export function ReviewFindings() {
  return (
    <div aria-hidden className="glass w-full max-w-[560px] rounded-[26px] p-5">
      <div className="flex items-baseline justify-between gap-3">
        <p className="min-w-0 truncate">
          <span className="font-mono text-[13px] font-medium">security-review</span>
          <span className="text-[12px] text-fg/50"> · Sentinel Labs</span>
        </p>
        <p className="shrink-0 text-[12px] text-fg/55">PR #412 · 38 files</p>
      </div>
      <ul className="mt-4 space-y-2.5">
        {FINDINGS.map((finding) => (
          <li key={finding.title} className="rounded-[16px] bg-bg/70 p-3.5">
            <p className="flex items-start gap-2.5">
              <span
                className={`mt-px shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${finding.severity === "High" ? "bg-[hsl(var(--hue-red)/0.14)] text-[hsl(var(--hue-red))]" : "bg-fg/[0.08] text-fg/60"}`}
              >
                {finding.severity}
              </span>
              <span className="min-w-0">
                <span className="block text-[13.5px] leading-snug font-medium">{finding.title}</span>
                <span className="mt-1 block truncate font-mono text-[11.5px] text-fg/45">{finding.where}</span>
                <span className="mt-1.5 block text-[12.5px] text-fg/65">{finding.fix}</span>
              </span>
            </p>
          </li>
        ))}
      </ul>
      <p className="mt-3.5 flex items-center gap-2 text-[12px] text-fg/50">
        <AlertTriangle className="size-3.5" />
        Reviewed in 6.8 s by a model tuned on 40,000 audited pull requests
      </p>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Data: dependencies checked against known vulnerabilities                    */
/* -------------------------------------------------------------------------- */

const PACKAGES = [
  { name: "sharp", version: "0.33.2", status: "CVE-2026-1187", tone: "red" },
  { name: "next", version: "16.3.8", status: "Clean", tone: "green" },
  { name: "jose", version: "6.1.0", status: "Clean", tone: "green" },
  { name: "pg", version: "8.16.3", status: "Clean", tone: "green" },
];

export function DependencyCheck() {
  return (
    <div aria-hidden className="glass w-full max-w-[420px] rounded-[26px] p-5">
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-mono text-[13px] font-medium">cve-lookup</p>
        <p className="text-[12px] text-fg/55">412 packages</p>
      </div>
      <ul className="mt-3 divide-y divide-fg/[0.08]">
        {PACKAGES.map((pkg) => (
          <li key={pkg.name} className="flex items-center justify-between gap-3 py-2.5">
            <span className="min-w-0 font-mono text-[13px]">
              {pkg.name}
              <span className="text-fg/45">@{pkg.version}</span>
            </span>
            <span
              className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11.5px] font-medium ${pkg.tone === "red" ? "bg-[hsl(var(--hue-red)/0.14)] text-[hsl(var(--hue-red))]" : "bg-[hsl(var(--hue-green)/0.14)] text-[hsl(var(--hue-green))]"}`}
            >
              {pkg.status}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[12px] text-fg/55">1 advisory. Upgrade sharp to 0.33.5.</p>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Content: a chapter from a technical handbook                                */
/* -------------------------------------------------------------------------- */

export function HandbookPage() {
  return (
    <div
      aria-hidden
      className="w-full max-w-[400px] rounded-[18px] bg-white p-6 text-[#1d1d1f] shadow-[0_0_0_0.5px_rgb(0_0_0/0.08),0_24px_48px_-18px_rgb(0_0_0/0.4)]"
    >
      <p className="flex items-center gap-2 text-[11px] font-semibold tracking-[0.08em] text-[hsl(var(--hue-violet))] uppercase">
        <BookOpen className="size-3.5" />
        Chapter 7
      </p>
      <p className="mt-2 text-[20px] leading-tight font-medium tracking-[-0.015em]">
        Memory coalescing, and why your kernel got slower
      </p>
      <p className="mt-2 text-[12px] text-black/45">The CUDA Performance Handbook · Lattice Press</p>
      <p className="fade-out-bottom mt-4 h-[84px] overflow-hidden text-[13px] leading-relaxed text-black/70">
        When threads in a warp read addresses that sit far apart, the hardware
        splits one memory transaction into many. A change as small as
        transposing a loop can halve a kernel&rsquo;s effective bandwidth,
        which is exactly what happens when a softmax reads its rows by column.
      </p>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Remote compute: kernel tests on a rented H100                              */
/* -------------------------------------------------------------------------- */

// Fixed utilisation samples, so the server and the client draw the same bars.
const UTILISATION = [
  12, 38, 71, 88, 94, 97, 96, 98, 95, 97, 99, 96, 98, 97, 93, 96, 98, 99, 97, 95, 96, 98, 94, 62,
  21,
];

export function GpuRun() {
  return (
    <div aria-hidden className="w-full max-w-[600px] rounded-[20px] bg-[#16161a] p-5 font-mono text-[12px] text-[#e8e8ea] shadow-[0_0_0_0.5px_rgb(0_0_0/0.6),0_30px_60px_-20px_rgb(0_0_0/0.6)] sm:text-[12.5px]">
      <div className="flex items-center justify-between gap-3 text-[11.5px]">
        <span className="flex items-center gap-2 text-white/80">
          <Cpu className="size-3.5" />
          h100-run · Fieldline Compute
        </span>
        <span className="text-white/45">NVIDIA H100 80GB</span>
      </div>
      <div className="mt-4 flex h-16 items-end gap-[3px]">
        {UTILISATION.map((value, i) => (
          <span
            key={i}
            style={{ height: `${value}%` }}
            className="flex-1 rounded-t-[2px] bg-[#32d74b]/80"
          />
        ))}
      </div>
      <p className="mt-1.5 flex justify-between text-[10.5px] text-white/35">
        <span>GPU utilisation</span>
        <span>21.4 s</span>
      </p>
      <div className="mt-4 space-y-1 border-t border-white/10 pt-3.5 leading-relaxed">
        <p className="truncate">
          <span className="text-white/45">$</span> pytest kernels/ -q
        </p>
        <p className="text-[#32d74b]">148 passed in 21.4s</p>
        <p className="truncate text-[#ff9f0a]">fused_softmax  p95 1.31 ms  (v2.2: 1.20 ms, +9%)</p>
      </div>
    </div>
  );
}
