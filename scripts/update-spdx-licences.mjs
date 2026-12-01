#!/usr/bin/env node
// Regenerates lib/skills/spdx-licences.json, the SPDX identifiers a skill's
// frontmatter `license` may name, from a pinned release of
// github.com/spdx/license-list-data.
//
//   node scripts/update-spdx-licences.mjs [tag]
//
// tag defaults to the release below. Bump it when SPDX publishes a new list,
// run this, and commit the JSON. Only identifiers are kept: Phase 8 fetches
// licence texts separately, once the data's own terms are checked.

import { writeFileSync } from "node:fs";

const TAG = process.argv[2] ?? "v3.29.0";
const url = `https://raw.githubusercontent.com/spdx/license-list-data/${TAG}/json/licenses.json`;

const response = await fetch(url);
if (!response.ok) throw new Error(`${url} answered ${response.status}`);
const data = await response.json();

const byId = (a, b) => a.localeCompare(b);
const ids = data.licenses.filter((l) => !l.isDeprecatedLicenseId).map((l) => l.licenseId).sort(byId);
const deprecated = data.licenses.filter((l) => l.isDeprecatedLicenseId).map((l) => l.licenseId).sort(byId);

const out = new URL("../lib/skills/spdx-licences.json", import.meta.url);
writeFileSync(out, `${JSON.stringify({ source: url, ids, deprecated }, null, 2)}\n`);
console.log(`Wrote ${ids.length} identifiers and ${deprecated.length} deprecated ones from ${TAG}.`);
