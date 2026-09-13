"use client";

import { Button } from "@/app/_shared/components/button";
import { TextField } from "@/app/_shared/components/inputs";
import Link from "next/link";
import type { SubmitEvent } from "react";
import SignUpController from "./controller";

export default function SignUp() {
  const {
    email,
    setEmail,
    password,
    setPassword,
    fn,
    setFn,
    ln,
    setLn,
    submit,
    error,
    loading,
  } = SignUpController();

  function handleSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    submit();
  }

  return (
    <div className="w-full max-w-sm">
      <h1 className="text-2xl font-semibold text-center text-fg">
        Create an account
      </h1>
      <form onSubmit={handleSubmit} className="mt-8 flex flex-col gap-4">
        <div className="flex items-center gap-2">
          <TextField
            label="First name"
            placeholder="Ada"
            value={fn}
            onChange={(e) => setFn(e.target.value)}
            error={error.fn}
          />
          <TextField
            label="Last name"
            placeholder="Lovelace"
            value={ln}
            onChange={(e) => setLn(e.target.value)}
            error={error.ln}
          />
        </div>
        <TextField
          label="Email"
          type="email"
          placeholder="a.lovelace@turing.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={error.email}
        />
        <TextField
          label="Password"
          type="password"
          placeholder="xRttgsf_3627&-ttzm$1vg0"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={error.password}
        />
        {error.form && (
          <p className="text-xs text-red-500 text-center">{error.form}</p>
        )}

        <Button className="mt-4" type="submit" disabled={loading}>
          {loading ? "Creating account…" : "Sign up"}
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
