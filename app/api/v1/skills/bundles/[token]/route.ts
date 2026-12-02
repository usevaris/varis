// GET  /v1/skills/bundles/{token}: one agent's bundle of a skill version,
// as a .tar.gz, from the link get_skill returns
//
// The handler lives in ./_lib. The underscore keeps Next from treating that
// folder as a route.

export { GET } from "./_lib/download";
