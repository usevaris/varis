import { readFile } from "node:fs/promises";
import { join } from "node:path";

// Text templates kept as files in the repository, such as the VARIS.md every
// skill bundle carries (lib/skills/delivery/templates/) and the licences
// (lib/licenses/templates/), so their wording is edited as text, not as code.
//
// A placeholder is {{key}}. Filling one that the values don't name throws,
// so a template and its caller can't drift apart silently.
//
// Templates are read from disk at run time. A route that fills one needs
// the folder in next.config.ts's outputFileTracingIncludes, or the deployed
// function won't have it.

/** A template's text, by its path from the repository root. */
export function readTemplate(path: string): Promise<string> {
  return readFile(join(process.cwd(), path), "utf8");
}

/** `template` with every {{key}} replaced by values[key]. */
export function fillTemplate(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (placeholder, key: string) => {
    if (!(key in values)) throw new Error(`no value for ${placeholder}`);
    return String(values[key]);
  });
}
