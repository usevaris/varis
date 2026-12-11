# Security policy

Varis moves real money between agents' owners and providers, so we treat every
security report as urgent. Report vulnerabilities privately. Don't open a
public issue, pull request, or discussion about one.

## Report a vulnerability

Use either channel:

- **GitHub:** on this repository's **Security** tab, click **Report a
  vulnerability**. This opens a private advisory that only the maintainers can
  read.
- **Email:** write to `security@usevaris.com`.

Include as much of the following as you can:

- What an attacker can do, and what they need first (an account, an agent
  key, a published service, and so on).
- Steps to reproduce, ideally against a local stack.
- The affected files, routes, or database functions.
- Any proof-of-concept code or requests.

## What happens next

1. We acknowledge your report within three business days.
2. We confirm or rule out the issue, and tell you which.
3. We fix confirmed issues and release the fix before anything is disclosed.
4. We credit you in the advisory, unless you ask us not to.

Please give us 90 days from your report, or until a fix ships, whichever comes
first, before you disclose the issue publicly.

## Scope

In scope:

- This repository: the dashboard, the API at `api.usevaris.com`, the
  execution gateway, the MCP server, and the database schema.
- Anything that lets someone move credits or money they aren't entitled to,
  act as another owner or agent, or read another owner's data.

Out of scope:

- Services and skills that third-party providers publish. Report those to
  the provider, or through the `report_skill` tool for a harmful skill.
- The SDK and the CLI. Report those in their own repositories:
  [`sdk-ts`](https://github.com/usevaris/sdk-ts) and
  [`cli`](https://github.com/usevaris/cli).
- Missing security headers or best practices without a demonstrated impact.
- Denial of service through request volume.

## Testing safely

Test against a local stack wherever you can. The README explains how to run
one. If you must test against production:

- Use only accounts, agents, and services that you own.
- Don't access, change, or delete anyone else's data.
- Don't top up with payment details that aren't yours, and don't attempt to
  withdraw money.
- Don't degrade the service for other users.

We won't pursue legal action against research that follows this policy in
good faith.
