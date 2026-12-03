// What a publishing run says to the creator: the check run on a commit, the
// email to the member who connected GitHub, and, from Phase 13b, the
// dashboard after an upload. One set of words for all three, so they never
// disagree.

import {
  type PipelineReport,
  type SkillReport,
  UNCATEGORISED_NOTICE,
} from "./pipeline";

export type ReportConclusion = "success" | "failure" | "neutral";

export type ReportSummary = {
  conclusion: ReportConclusion;
  /** One line. */
  title: string;
  /** Markdown: one section per skill, then deprecations and warnings. */
  summary: string;
};

/**
 * What happened to one skill, in full sentences: the check run, the push
 * email, and the upload page all read it.
 */
export function skillOutcomeText(report: SkillReport): string {
  const o = report.outcome;
  switch (o.kind) {
    case "published": {
      if (o.status === "held") {
        return `Version ${o.versionNumber} is held for review. Agents keep the last approved version until it's approved.`;
      }
      if (o.status === "blocked") {
        return `Version ${o.versionNumber} is blocked, so no agent will receive it. ${
          o.reasons.join(" ")
        }`.trim();
      }
      if (o.replaces) {
        return `Version ${o.versionNumber} is published. It replaces \`${o.replaces}\`, and agents that have \`${o.replaces}\` move to it at no charge.`;
      }
      return o.created
        ? `Version ${o.versionNumber} is published. Agents can install it now.`
        : `Version ${o.versionNumber} is published. Agents that have this skill receive it on their next update check.`;
    }
    case "listing_updated":
      return "We found no changes in the files, so no update will be delivered for this skill. Its price and categories are updated.";
    case "unchanged":
      return "We found no changes in the files, so no update will be delivered for this skill.";
    case "failed":
      return `This skill wasn't published. ${o.problems.join(" ")}`;
    case "link_required":
      return "This skill wasn't published: a skill with this name is published from the Varis dashboard. Approve the link on Varis to let this repository update it.";
    case "linked_elsewhere":
      return `This skill wasn't published: \`${o.repository}\` publishes a skill with this name, and only that repository can update it.`;
    case "linked_to_repository":
      return `This skill wasn't published: \`${o.repository}\` publishes a skill with this name. Disconnect the repository from the skill on Varis before uploading it.`;
  }
}

/** True when the skill didn't reach agents and the creator must act. */
export function isProblem(report: SkillReport): boolean {
  const o = report.outcome;
  return o.kind === "failed" || o.kind === "link_required" ||
    o.kind === "linked_elsewhere" ||
    o.kind === "linked_to_repository" ||
    (o.kind === "published" && o.status !== "approved");
}

/** The check run's, or the upload page's, summary of a whole run. */
export function summariseReport(report: PipelineReport): ReportSummary {
  // Count what didn't publish, and what did: a new version, or a listing
  // update. These decide the check run's colour and title below.
  const problems = report.skills.filter(isProblem).length;
  const published =
    report.skills.filter((s) =>
      (s.outcome.kind === "published" && s.outcome.status === "approved") ||
      s.outcome.kind === "listing_updated"
    ).length;

  // The summary, in Markdown: a heading per skill with what happened and
  // its notices, then the deprecated skills, then the warnings.
  const sections = report.skills.map((s) => {
    const lines = [`### \`${s.name}\``, "", skillOutcomeText(s)];
    for (const notice of s.notices) lines.push("", `- ${notice}`);
    return lines.join("\n");
  });
  if (report.deprecated.length > 0) {
    sections.push(
      [
        "### Deprecated",
        "",
        ...report.deprecated.map((name) =>
          `- \`${name}\` left the repository. Agents that have it keep it, and nobody new can install it.`
        ),
      ].join("\n"),
    );
  }
  if (report.warnings.length > 0) {
    sections.push(
      ["### Warnings", "", ...report.warnings.map((w) => `- ${w}`)].join("\n"),
    );
  }

  // The verdict, checked in order:
  //   no skills at all            grey, "No skills found"
  //   any skill not published     red, "1 of 2 skills not published"
  //   any skill published         green, "Published 2 skills"
  //   only deprecations           green, "Deprecated 1 skill"
  //   nothing changed             grey, "No skill changed"
  if (report.skills.length === 0 && report.deprecated.length === 0) {
    return {
      conclusion: "neutral",
      title: "No skills found",
      summary: [
        "Varis publishes each folder that holds a `SKILL.md`. This commit has none.",
        ...sections,
      ].join("\n\n"),
    };
  }

  const summary = sections.join("\n\n");
  if (problems > 0) {
    return {
      conclusion: "failure",
      title: `${problems} of ${report.skills.length} ${
        plural(report.skills.length, "skill")
      } not published`,
      summary,
    };
  }
  if (published > 0) {
    return {
      conclusion: "success",
      title: `Published ${published} ${plural(published, "skill")}`,
      summary,
    };
  }
  if (report.deprecated.length > 0) {
    return {
      conclusion: "success",
      title: `Deprecated ${report.deprecated.length} ${
        plural(report.deprecated.length, "skill")
      }`,
      summary,
    };
  }
  return { conclusion: "neutral", title: "No skill changed", summary };
}

/**
 * What the member who connected GitHub hears by email, or null when nothing
 * needs them: a skill that didn't publish, or one listed with no category.
 * Never sent for uploads; the creator is watching the page.
 */
export function reportEmailParagraphs(report: PipelineReport): string[] | null {
  // One line per skill that needs the creator; null, and no email, when
  // none does.
  const lines: string[] = [];
  for (const s of report.skills) {
    if (isProblem(s)) lines.push(`${s.name}: ${skillOutcomeText(s)}`);
    else if (s.notices.includes(UNCATEGORISED_NOTICE)) {
      lines.push(`${s.name}: ${UNCATEGORISED_NOTICE}`);
    }
  }
  return lines.length > 0 ? lines : null;
}

function plural(count: number, word: string): string {
  return count === 1 ? word : `${word}s`;
}
