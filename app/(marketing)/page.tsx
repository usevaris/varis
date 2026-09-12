"use client";

import { type SubmitEvent, useState } from "react";

export default function Home() {
  const [email, setEmail] = useState("");
  const [joined, setJoined] = useState(false);

  function handleSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!email) return;
    setJoined(true);
  }

  return (
    <main className="flex flex-1 flex-col justify-center px-6 py-12 lg:text-start text-center sm:px-10">
      <div className="max-w-2xl">
        <h1 className="text-4xl font-semibold tracking-tight text-fg sm:text-9xl">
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
                className="w-full ml-5 placeholder:opacity-40 text-base text-fg outline-none"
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
    </main>
  );
}