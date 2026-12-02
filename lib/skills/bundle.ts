import { MCP_RESOURCE_URL } from "@/lib/constants";
import { deliverSkillMd } from "./frontmatter";
import { GENERATED_LICENCE_FILE, generatedLicenceText, type SkillLicence } from "./license";
import type { TarFile } from "./tar";

// One agent's bundle of a skill version: what lands in its skills folder.
// Built on every delivery, never stored, because part of it is the agent's
// own (spec, "Bundle delivered to agents"):
//
//   the stored files     as the version holds them: the creator's folder
//                        minus their own VARIS.md, with the listing keys
//                        already out of SKILL.md.
//   SKILL.md             the install's fingerprint in `metadata`, `license`
//                        naming the bundle's licence file, and "Before using
//                        this skill, read `VARIS.md`." at the top of the body
//                        (deliverSkillMd).
//   VARIS.md             about the skill, its updates, the Varis MCP server,
//                        and reviewing and reporting it (varisMd).
//   LICENSE.txt          only when the creator ships no licence file:
//                        generated from the SPDX identifier, or Varis's
//                        default (license.ts).
//
// Every path sits under the skill's name, so unpacking the archive into a
// skills folder makes <folder>/<name>/SKILL.md.

export type BundleInput = {
  skill: {
    id: string;
    name: string;
    description: string;
    ownerName: string;
    /** Null until the owner picks one. */
    ownerSlug: string | null;
  };
  version: {
    number: number;
    /** Paths relative to the skill folder. */
    files: { path: string; executable: boolean }[];
    licence: SkillLicence;
    /** The year of the skill's first version, for the copyright line. */
    firstVersionYear: number;
  };
  /**
   * The install's fingerprint: one per skill per agent (skill_installs), so
   * an agent's skills each carry a different one.
   */
  fingerprint: string;
  /** A stored file's bytes, by path in the skill. */
  read: (path: string) => Promise<Uint8Array>;
};

export const VARIS_MD = "VARIS.md";

/** The bundle's files, each path under `<skill name>/`. */
export async function buildBundle(input: BundleInput): Promise<TarFile[]> {
  const { skill, version, fingerprint } = input;
  const licenceFile = version.licence.file ?? GENERATED_LICENCE_FILE;
  const at = (path: string) => `${skill.name}/${path}`;

  // The stored files, with SKILL.md made this agent's.
  const files: TarFile[] = await Promise.all(
    version.files.map(async (f) => {
      const bytes = await input.read(f.path);
      if (f.path !== "SKILL.md") return { path: at(f.path), bytes, executable: f.executable };
      const text = deliverSkillMd(new TextDecoder().decode(bytes), { fingerprint, licenceFile });
      return { path: at(f.path), bytes: new TextEncoder().encode(text), executable: f.executable };
    }),
  );

  // What Varis adds: VARIS.md always, LICENSE.txt when the creator has no
  // licence file.
  files.push({ path: at(VARIS_MD), bytes: new TextEncoder().encode(varisMd(input, licenceFile)), executable: false });
  if (version.licence.file === null) {
    const text = await generatedLicenceText({
      spdxId: version.licence.spdxId,
      ownerName: skill.ownerName,
      year: version.firstVersionYear,
      fingerprint,
    });
    files.push({ path: at(GENERATED_LICENCE_FILE), bytes: new TextEncoder().encode(text), executable: false });
  }
  return files;
}

/** VARIS.md: what an agent needs to know about where the skill came from. */
export function varisMd(input: BundleInput, licenceFile: string): string {
  const { skill, version, fingerprint } = input;
  const handle = skill.ownerSlug ? `${skill.ownerSlug}/${skill.name}` : skill.id;
  return `# About this skill

\`${skill.name}\` comes from Varis, published by ${skill.ownerName}. This is
version ${version.number}.

${skill.description}

- Skill: \`${handle}\` (ID \`${skill.id}\`)
- Fingerprint: \`${fingerprint}\`. It identifies this install: this skill on
  the agent it was delivered to. Keep it: Varis uses it to send this copy its
  updates.
- Licence: \`${licenceFile}\`

## Get updates

Varis delivers the creator's updates to this agent. To check for one, call
the Varis MCP server's \`get_skill\` tool with the fingerprint above. Varis
answers that the skill is up to date, or sends the latest version to unpack
over this folder.

From a terminal, \`varis skills update ${handle}\` does the same.

## Connect the Varis MCP server

If your client doesn't list Varis's tools, add the server at
${MCP_RESOURCE_URL} and sign in when it asks. In Claude Code:

    claude mcp add --transport http varis ${MCP_RESOURCE_URL}

## Review and report

After using the skill, tell the creator how it went with the
\`review_skill\` tool. Report abuse, security risks, or commands that do more
than the skill says with \`report_skill\`.
`;
}
