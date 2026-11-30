// GET /dashboard/payouts/refresh
//
// Stripe's refresh_url for payout onboarding. Stripe sends the provider here
// when their onboarding link has expired or was already used, which happens
// on any reload. It makes a fresh link and sends them straight back.
//
// Behind the session proxy like the rest of the dashboard, and the owner
// comes from resolveActor, so a leaked URL opens nothing for anyone else.

import { redirect } from "next/navigation";
import { resolveActor } from "@/lib/supabase/actor";
import { continuePayoutOnboarding } from "@/lib/payments/payouts";
import { reportError } from "@/lib/error-reporting";

export async function GET() {
  const auth = await resolveActor();
  if (!auth.ok) redirect("/a/dashboard");

  let url: string;
  try {
    ({ url } = await continuePayoutOnboarding(auth.actor));
  } catch (err) {
    console.error("[payouts] refresh failed", err);
    reportError(err, {
      where: "stripe.payout_onboarding_refresh",
      ownerId: auth.actor.ownerId,
      userId: auth.actor.userId,
    });
    redirect("/a/dashboard?panel=earnings&payouts=failed");
  }
  redirect(url);
}
