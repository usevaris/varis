"use client";

import { Suspense, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { showToast } from "@/app/_shared/components/toast";

/**
 * /sign-in/callback sends a failed GitHub link back to the page that started it
 * with ?github_link=failed. Says so once, then clears the parameter.
 */
export function LinkFailedToast({ path }: { path: string }) {
  return (
    <Suspense fallback={null}>
      <Toast path={path} />
    </Suspense>
  );
}

function Toast({ path }: { path: string }) {
  const params = useSearchParams();
  const router = useRouter();
  const failed = params.get("github_link") === "failed";

  useEffect(() => {
    if (!failed) return;
    showToast(
      "error",
      "Couldn't link that GitHub account. It may already belong to another Varis account.",
    );
    router.replace(path);
  }, [failed, path, router]);

  return null;
}
