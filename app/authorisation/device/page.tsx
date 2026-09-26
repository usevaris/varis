import type { Metadata } from "next";
import { normaliseUserCode } from "@/lib/auth/user-code";
import { findDeviceRequest } from "@/lib/auth/device-request";
import { DeviceApproval } from "./_components/device-approval";

export const metadata: Metadata = { title: "Approve CLI sign-in · Varis" };

/**
 * Where `varis login` sends the developer. The middleware has already made
 * sure they are signed in, carrying ?code= through sign-in when they were not.
 *
 * With a code, the request is looked up here on the server so the first paint
 * already shows the device asking. Without one, the page asks for the code the
 * terminal printed.
 */
export default async function DeviceAuthorisationPage(
  { searchParams }: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
  },
) {
  const { code } = await searchParams;
  const typed = typeof code === "string" ? code : "";

  let request = null;
  if (typed) {
    const userCode = normaliseUserCode(typed);
    request = userCode
      ? await findDeviceRequest(userCode)
      : { state: "not_found" as const };
  }

  // Keyed by the code, so entering a new one remounts with fresh state.
  return <DeviceApproval key={typed} typedCode={typed} initial={request} />;
}
