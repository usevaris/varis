import type { Metadata } from "next";
import { Clock, TriangleAlert } from "lucide-react";
import { serverClient } from "@/lib/supabase/server";
import { loadAgentConsent } from "@/lib/oauth/consent";
import { AgentConsent } from "./_components/agent-consent";

export const metadata: Metadata = {
  title: "Connect an agent · Varis",
  robots: { index: false, follow: false },
  // The request in the URL carries the client's state; keep it out of
  // Referer headers.
  referrer: "no-referrer",
};

/**
 * Where /v1/oauth/authorize sends the user, with the validated request signed
 * into ?request=. The middleware has already made sure they are signed in,
 * carrying the whole URL through sign-in when they were not.
 */
export default async function AgentAuthorisationPage(
  { searchParams }: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
  },
) {
  const { request } = await searchParams;
  const signed = typeof request === "string" ? request : "";

  const supabase = await serverClient();
  const { data: { user } } = await supabase.auth.getUser();
  // The middleware sends signed-out visitors to sign-in first.
  if (!user || !signed) return <StartAgain />;

  const consent = await loadAgentConsent(signed, user.id);

  if (consent.state === "expired") {
    return (
      <Notice
        icon={<Clock className="h-8 w-8 text-fg/60" />}
        title="This request has expired"
        body="Requests last 10 minutes. Start again from your client."
      />
    );
  }
  if (consent.state === "no_owner") {
    return (
      <Notice
        icon={<TriangleAlert className="h-8 w-8 text-amber-600" />}
        title="No workspace to connect"
        body="Your account isn't a member of any workspace."
      />
    );
  }
  if (consent.state !== "ready") return <StartAgain />;

  return (
    <AgentConsent
      request={signed}
      clientName={consent.request.clientName}
      clientHost={consent.clientHost}
      redirectHost={consent.redirectHost}
      loopbackOnly={consent.request.loopbackOnly}
      ownerName={consent.owner.name}
      existing={consent.existing}
    />
  );
}

function StartAgain() {
  return (
    <Notice
      icon={<TriangleAlert className="h-8 w-8 text-amber-600" />}
      title="Start again from your client"
      body="This link is incomplete or has been changed. Connect Varis again from your AI client."
    />
  );
}

function Notice(
  { icon, title, body }: { icon: React.ReactNode; title: string; body: string },
) {
  return (
    <div className="flex w-full h-full max-w-sm flex-col items-center justify-center text-center">
      {icon}
      <h1 className="mt-4 text-lg font-medium tracking-tight text-fg">{title}</h1>
      <p className="mt-3 text-sm text-fg/60">{body}</p>
    </div>
  );
}
