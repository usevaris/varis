#!/usr/bin/env node
// Regenerates the SPDX data skills use, from a pinned release of
// github.com/spdx/license-list-data:
//
//   lib/skills/publishing/spdx-licences.json  the identifiers a skill's frontmatter
//                                  `license` may name (license.ts).
//   lib/licenses/templates/        one <identifier>.txt per licence, for
//                                  the LICENSE.txt Varis generates when a
//                                  skill names an identifier but ships no
//                                  licence file.
//
//   node scripts/update-spdx-licences.mjs [tag]
//
// tag defaults to the release below. Bump it when SPDX publishes a new list,
// run this, and commit the results. Needs `tar` on the PATH.
//
// A template is the licence's plain text with its copyright line written as
// "{{year}}" and "{{owner}}", which license.ts fills in. Where SPDX marks a
// copyright placeholder (MIT's "Copyright (c) <year> <copyright holders>"),
// it becomes "Copyright (c) {{year}} {{owner}}" in place (a sample line with
// no slots, such as 0BSD's, is replaced whole); a licence with none gets "Copyright (c) {{year}} {{owner}}" on top. Varis's own default,
// LicenseRef-Varis.txt, lives in the same folder and isn't touched.

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const TAG = process.argv[2] ?? "v3.29.0";
const archive = `https://github.com/spdx/license-list-data/archive/refs/tags/${TAG}.tar.gz`;

// Download the release once and unpack only json/: licenses.json, and one
// details/<id>.json per licence with its text and template.
const work = mkdtempSync(join(tmpdir(), "spdx-"));
try {
  const response = await fetch(archive);
  if (!response.ok) throw new Error(`${archive} answered ${response.status}`);
  const tarball = join(work, "release.tar.gz");
  writeFileSync(tarball, Buffer.from(await response.arrayBuffer()));
  const root = `license-list-data-${TAG.replace(/^v/, "")}`;
  execFileSync("tar", ["-xzf", tarball, "-C", work, `${root}/json`]);
  const json = join(work, root, "json");

  // Identifiers, current and deprecated.
  const list = JSON.parse(readFileSync(join(json, "licenses.json"), "utf8"));
  const byId = (a, b) => a.localeCompare(b);
  const ids = list.licenses.filter((l) => !l.isDeprecatedLicenseId).map((l) => l.licenseId).sort(byId);
  const deprecated = list.licenses.filter((l) => l.isDeprecatedLicenseId).map((l) => l.licenseId).sort(byId);
  writeFileSync(
    new URL("../lib/skills/publishing/spdx-licences.json", import.meta.url),
    `${JSON.stringify({ source: archive, ids, deprecated }, null, 2)}\n`,
  );

  // Templates. SPDX's template marks the copyright line as a variable; find
  // its usual wording in the text, ignoring case, and swap its bracketed
  // slots for the placeholders: the year slot for {{year}}, any other
  // ("<copyright holders>", "[name of copyright owner]") for {{owner}}.
  const folder = new URL("../lib/licenses/templates/", import.meta.url);
  mkdirSync(folder, { recursive: true });
  for (const old of readdirSync(folder)) {
    if (old !== "LicenseRef-Varis.txt") rmSync(new URL(old, folder));
  }
  let filledInPlace = 0;
  const files = readdirSync(join(json, "details")).sort(byId);
  for (const file of files) {
    const details = JSON.parse(readFileSync(join(json, "details", file), "utf8"));
    const text = details.licenseText;
    if (text.includes("{{")) throw new Error(`${details.licenseId}'s text already has "{{"`);

    const original = /<<var;name="copyright";original="([^"]*)"/.exec(details.standardLicenseTemplate ?? "")?.[1]
      .trim();
    const at = original ? text.toLowerCase().indexOf(original.toLowerCase()) : -1;
    let template;
    if (at >= 0) {
      // A line with no year slot is a sample, such as 0BSD's "Copyright (C)
      // 2006 by Rob Landley": replace it whole.
      const slotted = text
        .slice(at, at + original.length)
        .replace(/[<[]\s*(year|yyyy)\s*[>\]]/i, "{{year}}")
        .replace(/<[^>]*>|\[[^\]]*\]/g, "{{owner}}");
      const placeholder = slotted.includes("{{year}}") ? slotted : "Copyright (c) {{year}} {{owner}}";
      template = text.slice(0, at) + placeholder + text.slice(at + original.length);
      filledInPlace++;
    } else {
      template = `Copyright (c) {{year}} {{owner}}\n\n${text}`;
    }
    writeFileSync(new URL(`${details.licenseId}.txt`, folder), template.endsWith("\n") ? template : `${template}\n`);
  }

  console.log(
    `Wrote ${ids.length} identifiers, ${deprecated.length} deprecated, and ${files.length} templates ` +
      `(${filledInPlace} with SPDX's copyright line filled in place) from ${TAG}.`,
  );
} finally {
  rmSync(work, { recursive: true, force: true });
}
