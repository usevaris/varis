"use client";

import { Button } from "@/app/_shared/components/button";
import { TextField } from "@/app/_shared/components/inputs";
import { AuthDivider, GitHubButton } from "../_components/github-button";
import { SwitchLink } from "../_components/switch-link";
import { VerifyEmailStep } from "../_components/verify-email-step";
import type { SubmitEvent } from "react";
import SignInController from "./controller";

export default function SignIn() {
  const {
    email,
    setEmail,
    password,
    setPassword,
    submit,
    error,
    loading,
    awaitingCode,
    changeEmail,
  } = SignInController();

  function handleSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    submit();
  }

  // Only for an account that never confirmed its email address.
  if (awaitingCode) {
    return <VerifyEmailStep email={email} onBack={changeEmail} />;
  }

  return (
    <div className="w-full max-w-xs">
      <h1 className="text-2xl font-medium text-center tracking-tight text-fg">
        Sign in
      </h1>
      <div className="mt-8">
        <GitHubButton />
      </div>
      <AuthDivider />
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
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
          {loading ? "Signing in…" : "Sign in"}
        </Button>
      </form>
      <p className="mt-12 text-sm text-center text-fg/60">
        Don&apos;t have an account?{" "}
        <SwitchLink href="/sign-up">Sign up</SwitchLink>
      </p>
    </div>
  );
}
