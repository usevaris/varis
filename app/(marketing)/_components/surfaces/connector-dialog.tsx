import { Plug } from "lucide-react";

/**
 * A generic AI client's "add a custom connector" dialog, filled in with the
 * Varis MCP URL. Generic on purpose: every client that supports MCP with
 * OAuth asks for the same two things.
 */
export function ConnectorDialog({ url }: { url: string }) {
  return (
    <div aria-hidden className="glass w-full max-w-[440px] rounded-[30px] p-6 sm:p-7">
      <span className="flex size-11 items-center justify-center rounded-[13px] bg-bg/80 shadow-[inset_0_0_0_0.5px_rgb(0_0_0/0.1)]">
        <Plug className="size-5" strokeWidth={1.75} />
      </span>
      <p className="mt-4 text-[19px] font-medium tracking-[-0.015em]">Add custom connector</p>
      <p className="mt-1 text-[13px] text-fg/55">Connect a remote MCP server.</p>
      <Field label="Name" value="Varis" />
      <Field label="Remote MCP server URL" value={url} mono />
      <div className="mt-6 flex justify-end gap-2 text-[13.5px] font-medium">
        <span className="rounded-full bg-fg/[0.08] px-5 py-2.5">Cancel</span>
        <span className="rounded-full bg-fg px-5 py-2.5 text-bg">Add</span>
      </div>
    </div>
  );
}

function Field({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="mt-4">
      <p className="text-[12px] font-medium text-fg/60">{label}</p>
      <p
        className={`mt-1.5 truncate rounded-[12px] bg-bg/80 px-3.5 py-2.5 shadow-[inset_0_0_0_0.5px_rgb(0_0_0/0.1)] ${mono ? "font-mono text-[12.5px]" : "text-[13.5px]"}`}
      >
        {value}
      </p>
    </div>
  );
}
