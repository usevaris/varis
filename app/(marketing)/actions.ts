"use server";

import { headers } from "next/headers";
import { joinWaitlist, type JoinResult } from "@/lib/waitlist/join";

/**
 * The waitlist form's submit. See lib/waitlist/join.ts.
 *
 * Reads the visitor's IP and location from the headers Vercel adds to every
 * request. Vercel overwrites x-forwarded-for with the real client address, so
 * a visitor can't spoof it past the rate limit. Locally none of these exist:
 * every request shares the "unknown" IP bucket and has no location.
 */
export async function joinWaitlistAction(
  email: string,
  honeypot?: string,
): Promise<JoinResult> {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    h.get("x-real-ip") ||
    "unknown";

  return joinWaitlist(email, {
    ip,
    honeypot,
    location: {
      countryCode: h.get("x-vercel-ip-country"),
      region: h.get("x-vercel-ip-country-region"),
      city: h.get("x-vercel-ip-city"),
    },
  });
}
