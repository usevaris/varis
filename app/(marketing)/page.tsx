"use client";

import { Copy } from "lucide-react";
import { type SubmitEvent, useState } from "react";

export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-16 px-6 py-12 text-center sm:px-16 lg:flex-row lg:justify-between lg:text-start">
      <div className="max-w-xl">
        <h1 className="text-4xl font-semibold tracking-tight text-fg sm:text-8xl">
          Sell to agents, everywhere.
        </h1>
        <div className="mt-10 overflow-hidden w-full">
          <table className="w-full text-left text-base">
            <tbody>
              <tr className="bg-fg/5">
                <td className="px-4 py-3 font-medium text-fg">Services</td>
                <td className="px-4 py-3 text-fg/70">
                  Sell compute and processes.
                </td>
              </tr>
              <tr className="">
                <td className="px-4 py-3 font-medium text-fg">Access</td>
                <td className="px-4 py-3 text-fg/70">
                  Bill agents for your data.
                </td>
              </tr>
              <tr className="bg-fg/5">
                <td className="px-4 py-3 font-medium text-fg">Assets</td>
                <td className="px-4 py-3 text-fg/70">
                  Monetise your tools and every skills.md.
                </td>
              </tr>
              <tr className="border-b border-fg/5">
                <td className="px-4 py-3 font-medium text-fg">
                  Developer-first
                </td>
                <td className="px-4 py-3 text-fg/70">SDKs coming soon</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <FlowIllustration />
    </main>
  );
}

const steps = [
  {
    title: "Setup",
    description: "Install the CLI to get started.",
    code: true,
  },
  {
    title: "Publish",
    description: "Deploy services from your IDE, or use the dashboard.",
  },
  {
    title: "Discover",
    description: "An agent finds a published service in the registry.",
  },
  {
    title: "Invoke",
    description:
      "Varis authorises the request, charge the agent, and invokes your services.",
  },
  {
    title: "Settle",
    description: "You gets paid, and the transaction stays auditable.",
  },
];

function FlowIllustration() {
  const [email, setEmail] = useState("");
  const [joined, setJoined] = useState(false);

  function handleSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!email) return;
    setJoined(true);
  }

  return (
    <div className="hidden w-full max-w-md shrink-0 lg:block lg:mr-16">
      <ol className="relative flex flex-col gap-12">
        <div
          aria-hidden
          className="absolute top-2 bottom-2 left-[16px] w-px bg-fg/10"
        />
        {steps.map((step, i) => (
          <li key={step.title} className="relative flex gap-5 text-left">
            <span className="relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-fg/15 bg-bg text-xs font-medium text-fg">
              {i + 1}
            </span>
            <div className="min-w-0 w-full">
              <p className="font-medium text-fg">{step.title}</p>
              <p className="mt-1 text-sm text-fg/60">{step.description}</p>
              {step.code && (
                <>
                  <div className="mt-3 w-full flex  items-center overflow-hidden bg-fg/8">
                    <pre className="overflow-x-auto px-3 py-2.5 font-mono text-xs text-fg">
                      <span className="select-none text-fg/50">$ </span>
                      <span className="text-red-400">brew </span>
                      <span className="text-amber-400">install </span>
                      <span className="text-blue-400">varis </span>
                    </pre>
                    <button className="ml-auto mr-3 cursor-pointer text-fg/60 hover:text-fg">
                      <Copy size={16} className="" />
                    </button>
                  </div>
                  <p className="mt-1.5 text-[10px] text-fg/40">
                    CLI and SDK coming soon.
                  </p>
                </>
              )}
            </div>
          </li>
        ))}
      </ol>

      {joined
        ? (
          <p className="mt-10 text-base font-medium text-fg">
            You&apos;re on the list — we&apos;ll be in touch.
          </p>
        )
        : (
          <form
            onSubmit={handleSubmit}
            className="mt-10 flex max-w-xl rounded-full border border-fg/10 bg-transparent px-2 py-2 flex-col gap-3 transition-colors focus-within:border-fg/20 sm:flex-row"
          >
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="a.lovelace@turing.com"
              className="w-full ml-5 placeholder:opacity-50 text-base text-fg outline-none"
            />
            <button
              type="submit"
              className="shrink-0 rounded-full bg-blue-500 px-6 py-3 text-sm font-medium text-white transition-colors hover:opacity-90"
            >
              Join the waitlist
            </button>
          </form>
        )}
    </div>
  );
}
