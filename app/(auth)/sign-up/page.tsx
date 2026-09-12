"use client";

import { Button } from "@/lib/web/components/button";
import { TextField } from "@/lib/web/components/inputs";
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
        <div className="flex items-center gap-2">
          <TextField label="First name" placeholder="Ada" />
          <TextField label="Last name" placeholder="Lovelace" />
        </div>
        <TextField
          label="Email"
          type="email"
          placeholder="a.lovelace@turing.com"
        />
        <TextField
          label="Password"
          type="password"
          placeholder="xRttgsf_3627&-ttzm$1vg0"
        />

        <Button type="submit">
          Sign up
        </Button>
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
