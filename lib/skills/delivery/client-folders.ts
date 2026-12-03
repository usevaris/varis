// Where each AI app reads skills from, for the unpack command get_skill
// returns and, later, the CLI's --<client> flags (spec, "CLI"; plan, "Skill
// install folders").
//
// The names and user-wide folders follow Vercel's skills CLI (skills.sh,
// src/agents.ts), checked against each vendor's docs where the plan notes
// it. An agent's app is read from agents.client_name, the name its OAuth
// client registered with, matched loosely because apps word it their own
// way ("Claude Code", "claude-code"). An app not listed, or an agent created
// with a key and no client name, gets ~/.agents/skills, which several apps
// read as well as their own.

export type SkillClient = {
  /** The skills.sh name, as the CLI flag will spell it. */
  id: string;
  /** The user-wide skills folder, ~ for the home folder. */
  folder: string;
  /** Matches the app's registered client name. */
  match: RegExp;
};

/** The folder for an app Varis doesn't know. */
export const DEFAULT_SKILLS_FOLDER = "~/.agents/skills";

export const SKILL_CLIENTS: SkillClient[] = [
  { id: "claude-code", folder: "~/.claude/skills", match: /claude[\s_-]*code/i },
  { id: "codex", folder: "~/.agents/skills", match: /codex/i },
  { id: "github-copilot", folder: "~/.copilot/skills", match: /copilot|visual studio code|vs[\s_-]*code/i },
  { id: "cursor", folder: "~/.cursor/skills", match: /cursor/i },
  { id: "gemini-cli", folder: "~/.gemini/skills", match: /gemini/i },
  { id: "opencode", folder: "~/.config/opencode/skills", match: /open[\s_-]*code/i },
  { id: "amp", folder: "~/.config/agents/skills", match: /\bamp\b/i },
  // Not yet checked against the vendors' own docs.
  { id: "goose", folder: "~/.config/goose/skills", match: /goose/i },
  { id: "windsurf", folder: "~/.codeium/windsurf/skills", match: /windsurf/i },
];

/** The skills folder for an app, by its registered client name. */
export function skillsFolderFor(clientName: string | null): string {
  if (!clientName) return DEFAULT_SKILLS_FOLDER;
  return SKILL_CLIENTS.find((c) => c.match.test(clientName))?.folder ?? DEFAULT_SKILLS_FOLDER;
}

/** The shell command that downloads a bundle and unpacks it into `folder`. */
export function unpackCommand(url: string, folder: string): string {
  return `mkdir -p ${folder} && curl -fsSL "${url}" | tar -xz -C ${folder}`;
}
