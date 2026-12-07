// GET /api/jobs/prune-skill-uploads, public as
// api.usevaris.com/jobs/prune-skill-uploads
//
// Run by pg_cron (supabase/schemas/public/configs/002_cron_jobs.sql) every
// hour when a dashboard skill upload was abandoned more than a day ago,
// through private.call_job, which sends CRON_SECRET as a bearer token;
// anything else gets 401. Deletes those staged files. How uploads stage is
// in lib/skills/upload/upload.ts.
//
// The route answers 202 at once and works after the response
// (../_lib/accept-job.ts).

import { pruneStaleUploads } from "@/lib/skills/upload/upload";
import { acceptJob } from "../_lib/accept-job";
import { isCron } from "../_lib/is-cron";

export const maxDuration = 60;

export async function GET(request: Request) {
  if (!isCron(request.headers.get("authorization"))) {
    return new Response("Unauthorized", { status: 401 });
  }

  return acceptJob("prune-skill-uploads", async () => {
    const deleted = await pruneStaleUploads();
    console.info("[prune-skill-uploads] deleted", { deleted });
  });
}
