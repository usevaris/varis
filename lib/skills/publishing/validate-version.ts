// The validation stage: whether a new version may reach agents.
//
// approved  delivered.
// held      waits for a human; agents keep the last approved version.
// blocked   never delivered.
//
// Safety and security validation is an open decision (.docs/project.md):
// what the rules check, what blocks, and what holds. Until it's designed,
// this hook approves every version, so the pipeline, the status column, and
// delivery are built around it now. Rules only this sprint, no LLM.

export type ValidationInput = {
  ownerId: string;
  skillName: string;
  /** The version's files, relative to the skill folder. */
  files: { path: string; size: number }[];
  /** Reads a file's text, for rules that look inside. */
  readText: (path: string) => Promise<string>;
};

export type ValidationVerdict = {
  status: "approved" | "held" | "blocked";
  /** For the creator, in check-run words. Empty when approved. */
  reasons: string[];
};

/** Decides whether a version may be delivered. Approves everything for now. */
export async function validateSkillVersion(input: ValidationInput): Promise<ValidationVerdict> {
  void input; // Read by the rules, once they exist.
  return { status: "approved", reasons: [] };
}
