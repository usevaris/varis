"use client";

import { type FormEvent, useState } from "react";
import { Button } from "@/app/_shared/components/button";
import { TextField } from "@/app/_shared/components/inputs";
import { githubLinkCallbackUrl } from "@/lib/auth/github";
import { useSetHandle } from "@/lib/queries/handle";
import { browserClient } from "@/lib/supabase/client";
import type { HandleState } from "@/lib/workspace/handle";
import { LinkFailedToast } from "./link-failed-toast";

// The one thing a workspace needs before it publishes anything: its handle,
// the first half of `handle/name` for skills now and for services later. It
// takes the whole page on /a/skills and /a/services until it's set, and
// nothing else competes with it: no create buttons, no About card, no GitHub
// steps. Those come when the creator publishes.
//
// "Use your GitHub username" links GitHub when it isn't yet, and returns
// here with the username in the field; once linked, it fills the field.
// The creator still confirms with Save.
export function HandleSetup(
  { state, returnPath }: { state: HandleState; returnPath: string },
) {
  const [slug, setSlug] = useState(
    state.githubUsername ?? state.suggestedSlug ?? "",
  );
  const save = useSetHandle();

  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate(slug);
  }

  return (
    <div className="flex-1 flex items-center justify-center px-6 py-6 pb-32">
      <LinkFailedToast path={returnPath} />
      <div className="w-full max-w-sm flex flex-col gap-10">
        <div className="flex flex-col gap-3">
          <h2 className="text-xl font-medium">Pick your workspace username</h2>
          <p className="text-sm text-fg/70">
            Agents and install commands use this to find your services and
            skills.
          </p>
        </div>

        <form onSubmit={submit} className="flex flex-col gap-3">
          <div className="flex items-start gap-3">
            <TextField
              aria-label="Handle"
              wrapperClassName="flex-1"
              value={slug}
              onChange={(event) => setSlug(event.target.value)}
              error={save.error?.message}
              placeholder="your-handle"
              autoComplete="off"
              spellCheck={false}
            />
            <Button
              type="submit"
              disabled={save.isPending || slug.trim() === ""}
            >
              {save.isPending ? "Saving…" : "Save handle"}
            </Button>
          </div>
          <p className="text-xs text-fg/60">
            Lowercase letters, numbers, and hyphens, up to 39 characters.
          </p>
        </form>

        <UseGitHubUsername
          username={state.githubUsername}
          current={slug}
          onUse={setSlug}
          returnPath={returnPath}
        />
      </div>
    </div>
  );
}

function UseGitHubUsername({ username, current, onUse, returnPath }: {
  username: string | null;
  current: string;
  onUse: (username: string) => void;
  returnPath: string;
}) {
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Linked, and the field already holds it: nothing to offer.
  if (username && current === username) return null;

  async function linkGitHub() {
    setError(null);
    setOpening(true);
    const { error: linkError } = await browserClient().auth.linkIdentity({
      provider: "github",
      options: {
        redirectTo: githubLinkCallbackUrl(window.location.origin, returnPath),
      },
    });
    // On success the browser is already leaving for GitHub.
    if (linkError) {
      setOpening(false);
      setError(linkError.message);
    }
  }

  return (
    <div className="flex flex-col gap-2 items-start">
      <Button
        variant="ghost"
        disabled={opening}
        onClick={username ? () => onUse(username) : linkGitHub}
      >
        {opening ? "Opening GitHub…" : "Use your GitHub username"}
      </Button>
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  );
}
