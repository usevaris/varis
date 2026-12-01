// GET /a/github/connect?next=<page>: where every Connect GitHub button
// links, on /a/skills, /a/services, or /a/settings.
//
// Remembers the page the creator started from, so they land back on it
// afterwards, and sends them to the app's install page on GitHub. How the
// whole connection works is in lib/github/connect.ts.

import { type NextRequest, NextResponse } from "next/server";
import { githubAppInstallUrl, rememberGithubReturnPath } from "@/lib/github/connect";

export async function GET(request: NextRequest) {
  const response = NextResponse.redirect(githubAppInstallUrl());
  rememberGithubReturnPath(response, request.nextUrl.searchParams.get("next") ?? "");
  return response;
}
