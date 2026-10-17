/**
 * The visitor's desktop OS, for showing the right install command first.
 * Read it with useSyncExternalStore(neverChanges, visitorOs, () => null):
 * the server can't know it, so it renders the default and React swaps in
 * the visitor's OS right after hydration, without a mismatch.
 */

export type DesktopOs = "macos" | "linux" | "windows";

/**
 * The visitor's desktop OS, or null when it can't run the CLI (a phone) or
 * can't be told. Prefers User-Agent Client Hints, where the browser has them.
 */
export function visitorOs(): DesktopOs | null {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const platform = (nav.userAgentData?.platform ?? "").toLowerCase();
  const agent = navigator.userAgent.toLowerCase();

  if (/android|iphone|ipad|ipod/.test(agent)) return null;
  if (platform.includes("win") || agent.includes("windows")) return "windows";
  if (platform.includes("mac") || agent.includes("mac os")) return "macos";
  if (platform.includes("linux") || agent.includes("linux")) return "linux";
  return null;
}

/** The OS doesn't change while a page is open, so there's nothing to subscribe to. */
export function neverChanges() {
  return () => {};
}
