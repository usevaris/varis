"use server";

import { headers } from "next/headers";
import { joinWaitlist, type JoinResult } from "@/lib/waitlist/join";
import { clientIp } from "@/lib/rate-limit";

/**
 * The waitlist form's submit. See lib/waitlist/join.ts.
 *
 * Reads the visitor's IP (see clientIp in lib/rate-limit.ts) and location
 * from the headers Vercel adds to every request. Locally there is no
 * location.
 */
export async function joinWaitlistAction(
  email: string,
  honeypot?: string,
): Promise<JoinResult> {
  const h = await headers();
  return joinWaitlist(email, {
    ip: clientIp(h),
    honeypot,
    location: {
      countryCode: h.get("x-vercel-ip-country"),
      region: h.get("x-vercel-ip-country-region"),
      city: h.get("x-vercel-ip-city"),
    },
  });
}
