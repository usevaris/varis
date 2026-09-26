"use server";

import { joinWaitlist, type JoinResult } from "@/lib/waitlist/join";

/** The waitlist form's submit. See lib/waitlist/join.ts. */
export async function joinWaitlistAction(email: string): Promise<JoinResult> {
  return joinWaitlist(email);
}
