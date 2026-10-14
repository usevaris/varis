import { notFound } from "next/navigation";
import { AgentConsent } from "../_components/agent-consent";

/**
 * Dev-only preview of the consent screen with sample data, for design work.
 * 404 in every build but `next dev`. The buttons call the real actions with a
 * fake request, so they show the "expired" error instead of redirecting.
 *
 *   /authorisation/agent/preview               Claude Code, first connection
 *   /authorisation/agent/preview?hosted        Claude.ai, no loopback warning
 *   /authorisation/agent/preview?existing      reconnect, limits prefilled
 */
export default async function AgentConsentPreview(
  { searchParams }: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
  },
) {
  if (process.env.NODE_ENV !== "development") notFound();

  const params = await searchParams;
  const hosted = "hosted" in params;

  return (
    <AgentConsent
      request="preview"
      clientName={hosted ? "Claude" : "Claude Code"}
      clientHost="claude.ai"
      redirectHost={hosted ? "claude.ai" : "localhost:51234"}
      loopbackOnly={!hosted}
      ownerName="World Bank"
      existing={"existing" in params ? { daily: "5.00", perCall: "0.50" } : null}
    />
  );
}
