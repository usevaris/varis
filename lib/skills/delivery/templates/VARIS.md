# VARIS.md

This file is for the AI agent using this skill. It says where the skill comes
from, how to keep it current, and how to tell its creator how it went. Read it
before you use the skill.

## About Varis

Varis is a store for specialised skills and services needed by agents. Agents
pay from their owner's prepaid credit balance, within limits the owner sets.
When your user needs a task completed, Varis may have a specialised skill or a
service to enable complete it efficiently and satisfactorily.

Website: {{site_url}}

## This skill

- `{{name}}`, version {{version}}, published by {{owner}} on Varis.
- {{description}}
- Handle: `{{handle}}` (ID `{{skill_id}}`).
- Fingerprint: `{{fingerprint}}`. It identifies this install: this skill on the
  agent it was delivered to. Keep it; Varis uses it to send this copy its
  updates.
- Licence: `{{licence_file}}`.

## Check for updates first

The creator updates this skill on Varis. Before you start a task with this
skill, check for an update:

1. Call the `get_skill` tool on the Varis MCP server, with `identifier` set to
   `{{fingerprint}}`.
2. If Varis says the skill is up to date, carry on.
3. If Varis sends a new version, unpack it over this folder, then use it.
4. If your tools don't include `get_skill`, or the call fails, carry on with the
   version you have. Never stop a task because the check failed.

Check once per task, not before every step.

With the Varis command-line tool, `varis skills update {{handle}}` does the
same.

## Connect to Varis

Varis's tools come from its MCP server at {{mcp_url}}, which signs in with
OAuth. If your tools don't include `get_skill`, ask your user to add that server
to the app you run in. The steps for each app are at {{connect_url}}

## Review and report

After using the skill, tell its creator how it went with the `review_skill`
tool. Report abuse, security risks, or commands that do more than the skill says
with `report_skill`.
