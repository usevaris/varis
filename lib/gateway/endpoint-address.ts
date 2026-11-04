// Keeps the gateway from calling addresses that aren't on the public internet.
//
// A provider endpoint is a URL a developer chose. Pointed at a private address,
// such as 10.0.0.5, 169.254.169.254, or 127.0.0.1, the gateway would make a
// signed request into whatever network it runs in (server-side request
// forgery). Three places stop that:
//
//   1. Publish: isPrivateAddress rejects an endpoint whose host is a private IP
//      written out (app/api/v1/services/_lib/fields.ts).
//   2. Every call: resolvesToPublicAddress looks the host up again and refuses
//      to call it if any address is private (invocations/_lib/provider.ts). This
//      covers DNS changed after publish, and an endpoint_url a member wrote
//      straight through the Supabase API, skipping the publish checks.
//   3. Redirects are never followed, so a public endpoint can't bounce the
//      call somewhere private.
//
// What's left: the gateway looks the host up, then fetch looks it up again
// to connect. A DNS server answering public then private within milliseconds
// could slip between the two. Endpoints must be https and the certificate is
// verified, so an internal host would also need a valid certificate for the
// attacker's domain. Recorded in .docs/post-mvp.md.

import "server-only";
import { lookup as dnsLookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

/**
 * Every range that isn't publicly routable: private networks, loopback,
 * link-local (cloud metadata lives at 169.254.169.254), carrier-grade NAT,
 * documentation and benchmarking ranges, multicast, and reserved space.
 * IPv4-mapped IPv6 addresses (::ffff:10.0.0.1) are checked against the IPv4
 * ranges by BlockList itself.
 */
const PRIVATE_RANGES = new BlockList();
for (
  const [network, prefix] of [
    ["0.0.0.0", 8],
    ["10.0.0.0", 8],
    ["100.64.0.0", 10],
    ["127.0.0.0", 8],
    ["169.254.0.0", 16],
    ["172.16.0.0", 12],
    ["192.0.0.0", 24],
    ["192.0.2.0", 24],
    ["192.168.0.0", 16],
    ["198.18.0.0", 15],
    ["198.51.100.0", 24],
    ["203.0.113.0", 24],
    ["224.0.0.0", 4],
    ["240.0.0.0", 4],
  ] as const
) {
  PRIVATE_RANGES.addSubnet(network, prefix, "ipv4");
}
for (
  const [network, prefix] of [
    ["::", 128], // unspecified
    ["::1", 128], // loopback
    ["64:ff9b::", 96], // NAT64, which can map to any IPv4 address
    ["100::", 64], // discard
    ["2001:db8::", 32], // documentation
    ["fc00::", 7], // unique local
    ["fe80::", 10], // link-local
    ["ff00::", 8], // multicast
  ] as const
) {
  PRIVATE_RANGES.addSubnet(network, prefix, "ipv6");
}

/** A URL's hostname without IPv6 brackets: [::1] becomes ::1. */
function bareHost(hostname: string): string {
  return hostname.startsWith("[") && hostname.endsWith("]")
    ? hostname.slice(1, -1)
    : hostname;
}

/**
 * Is this IP address outside the public internet? False for anything that
 * isn't an IP address, such as a hostname.
 */
export function isPrivateAddress(address: string): boolean {
  const host = bareHost(address);
  const family = isIP(host);
  if (family === 0) return false;
  return PRIVATE_RANGES.check(host, family === 4 ? "ipv4" : "ipv6");
}

export type Lookup = (
  hostname: string,
) => Promise<{ address: string; family: number }[]>;

const lookupAll: Lookup = (hostname) => dnsLookup(hostname, { all: true });

/**
 * Does every address this hostname resolves to sit on the public internet?
 * False when any address is private, or when the name doesn't resolve: a
 * call that can't be checked is not made.
 */
export async function resolvesToPublicAddress(
  hostname: string,
  lookup: Lookup = lookupAll,
): Promise<boolean> {
  const host = bareHost(hostname);
  if (isIP(host) !== 0) return !isPrivateAddress(host);

  let addresses: { address: string }[];
  try {
    addresses = await lookup(host);
  } catch {
    return false;
  }
  return addresses.length > 0 &&
    addresses.every(({ address }) => !isPrivateAddress(address));
}
