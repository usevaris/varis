"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { SubmitEvent } from "react";

export default function SignUp() {
  const router = useRouter();

  function handleSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    router.push("/dashboard");
  }

  return (
    <div className="w-full max-w-sm">
      <h1 className="text-2xl font-semibold text-center text-fg">
        Create an account
      </h1>
      <form onSubmit={handleSubmit} className="mt-8 flex flex-col gap-4">
        <div className="flex items-center gap-4">
          <input
            type="text"
            required
            placeholder="First Name"
            className="w-full rounded-lg border border-black/[.08] bg-transparent px-4 py-2.5 text-sm outline-none focus:border-fg dark:border-white/[.145]"
          />
          <input
            type="text"
            required
            placeholder="Last Name"
            className="w-full rounded-lg border border-black/[.08] bg-transparent px-4 py-2.5 text-sm outline-none focus:border-fg dark:border-white/[.145]"
          />
        </div>
        <input
          type="email"
          required
          placeholder="Email"
          className="w-full rounded-lg border border-black/[.08] bg-transparent px-4 py-2.5 text-sm outline-none focus:border-fg dark:border-white/[.145]"
        />
        <input
          type="password"
          required
          placeholder="Password"
          className="w-full rounded-lg border border-black/[.08] bg-transparent px-4 py-2.5 text-sm outline-none focus:border-fg dark:border-white/[.145]"
        />
        <button
          type="submit"
          className="mt-2 w-full rounded-full bg-fg px-5 py-2.5 text-sm font-medium text-bg transition-colors hover:bg-[#383838] dark:hover:bg-[#ccc]"
        >
          Sign up
        </button>
      </form>
      <p className="mt-16 text-sm text-fg/70 text-center">
        Already have an account?{" "}
        <Link href="/sign-in" className="font-medium text-fg">
          Sign in
        </Link>
      </p>
    </div>
  );
}
