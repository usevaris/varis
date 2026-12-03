"use client";

import { useState } from "react";
import { Button } from "@/app/_shared/components/button";
import { githubLinkCallbackUrl } from "@/lib/auth/github";
import { githubConnectHref } from "@/lib/github/connect-paths";
import type { SetupState } from "@/lib/skills/dashboard";
import { browserClient } from "@/lib/supabase/client";

const SKILLS_PATH = "/a/skills";

// The create action at the top of /a/skills, for publishing from GitHub. It
// takes the creator through what's left, one step per click:
//
//   1. Link GitHub. The webhook knows who pushed only by GitHub user ID, and
//      publishes only for a linked member.
//   2. Install the Varis app on the repositories that hold skills.
//   3. Then it adds repositories to the installation.
//
// Nothing here is needed to start: uploading from the dashboard (Phase 13b)
// needs no GitHub at all.
export function PublishFromGitHub({ setup }: { setup: SetupState }) {
  const [opening, setOpening] = useState(false);

  if (!setup.githubLinked) {
    return (
      <Button
        variant="secondary"
        disabled={opening}
        title="Link the GitHub account you push with, then install the Varis app"
        onClick={async () => {
          setOpening(true);
          const { error } = await browserClient().auth.linkIdentity({
            provider: "github",
            options: {
              redirectTo: githubLinkCallbackUrl(
                window.location.origin,
                SKILLS_PATH,
              ),
            },
          });
          // On success the browser is already leaving for GitHub.
          if (error) setOpening(false);
        }}
      >
        {opening ? "Opening GitHub…" : "Publish from GitHub"}
      </Button>
    );
  }

  const installed = setup.installations.length > 0;
  return (
    <Button
      variant="secondary"
      href={githubConnectHref(SKILLS_PATH)}
      title={installed
        ? `Installed on ${setup.installations.map((i) => i.login).join(", ")}`
        : "Pick the repositories that hold your skills. Varis only reads them."}
    >
      {installed ? "Add repositories" : "Install on GitHub"}
    </Button>
  );
}
