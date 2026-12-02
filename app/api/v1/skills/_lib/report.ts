// report_skill: an agent flags a skill for a person to look at (Q25). The
// report goes to the private queue (public.submit_report), then an email to
// PLATFORM_ALERT_EMAIL says one arrived.
//
// The subject is the most specific thing the agent named: the version an
// install has, for a fingerprint, or the skill, for an ID or handle.

import type { ErrorCode } from "@/lib/api/response";
import type { Email } from "@/lib/email/resend";
import { queuePlatformAlert } from "@/lib/email/platform-alert";
import { adminClient } from "@/lib/supabase/admin";
import type { AgentActor } from "@/lib/supabase/gateway-actor";
import { ALERT_FROM } from "@/app/api/jobs/reconcile-topups/_lib/alert-email";
import { FINGERPRINT, resolveSkillId } from "./resolve";

export const REPORT_REASONS = ["abuse", "security", "overreach", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export type ReportResult =
  | { ok: true; reportId: string }
  | { ok: false; status: number; error: { code: ErrorCode; message: string } };

export async function reportSkill(args: {
  actor: AgentActor;
  skill: string;
  reason: ReportReason;
  details: string; 
}): Promise<ReportResult> {
  const subjectId = await reportSubject(args.skill.trim());
  if (!subjectId) {
    return { ok: false, status: 404, error: { code: "not_found", message: "No skill matches that." } };
  }

  const { data, error } = await adminClient().rpc("submit_report", {
    arg_agent_id: args.actor.agentId,
    arg_subject_id: subjectId,
    arg_reason: args.reason,
    arg_details: args.details,
  });
  if (error) {
    if (error.message === "subject_not_found") {
      return { ok: false, status: 404, error: { code: "not_found", message: "No skill matches that." } };
    }
    throw new Error(`submit_report failed: ${error.code} ${error.message}`);
  }

  const reportId = data as string;
  await queuePlatformAlert((to) => reportAlertEmail({ reportId, subjectId, ...args }, to), "skill_report");
  return { ok: true, reportId };
}

/** The version an install has, or the skill an ID or handle names. */
async function reportSubject(ref: string): Promise<string | null> {
  const db = adminClient();
  if (FINGERPRINT.test(ref)) {
    const { data, error } = await db
      .from("skill_version_installs").select("skill_version_id").eq("fingerprint", ref)
      .order("delivered_at", { ascending: false }).limit(1)
      .overrideTypes<{ skill_version_id: string }[], { merge: false }>();
    if (error) throw new Error(`skill_version_installs read failed: ${error.code}`);
    return data?.[0]?.skill_version_id ?? null;
  }
  return (await resolveSkillId(db, ref)) ?? null;
}

function reportAlertEmail(
  report: { reportId: string; subjectId: string; reason: ReportReason; details: string; actor: AgentActor },
  to: string,
): Email {
  const lines = [
    `An agent reported ${report.subjectId} for ${report.reason}.`,
    `Report: ${report.reportId}. Agent: ${report.actor.agentId}, owner ${report.actor.ownerId}.`,
    "",
    report.details,
  ];
  const escape = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  return {
    from: ALERT_FROM,
    to,
    subject: `Skill reported for ${report.reason}: ${report.subjectId}`,
    text: lines.join("\n"),
    html: lines.filter((l) => l !== "").map((l) => `<p>${escape(l)}</p>`).join("\n"),
    idempotencyKey: `skill-report-${report.reportId}`,
  };
}
