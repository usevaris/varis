# Submitting issues

Issues are for bugs and feature requests in the Varis app. Before you open one,
check where it belongs:

- **A security vulnerability:** don't open an issue. Follow
  [`SECURITY.md`](SECURITY.md).
- **The SDK or the CLI:** open the issue in
  [`sdk-ts`](https://github.com/usevaris/sdk-ts) or
  [`cli`](https://github.com/usevaris/cli).
- **The documentation:** open the issue in
  [`docs`](https://github.com/usevaris/docs).
- **A service or skill that a provider publishes:** contact the provider.
- **Your account, a charge, or a payout:** email `hello@usevaris.com`. Never
  post account details, keys, or tokens in an issue.

## Before you open an issue

1. Search the open and closed issues. If one already describes your problem, add
   what's new to it rather than opening another.
2. Check that the problem happens on the latest version of `main`, or on
   `usevaris.com` today.

## Report a bug

Give the issue a title that names what goes wrong, such as "Earnings page shows
the wrong payout date". Then include:

- **What you did:** the steps, in order, from a state someone else can
  reproduce.
- **What you expected.**
- **What happened instead:** the error message, status code, and request ID if
  the API returned one.
- **Where:** production or a local stack, and your browser, Node.js, or
  operating system version when it matters.

Remove credentials before you paste anything. Agent keys start with `var_ak_`,
CLI tokens with `var_dt_`, and OAuth tokens with `var_oat_`. If you posted one
by mistake, revoke it on the dashboard straight away.

## Request a feature

Describe the problem you're trying to solve before the solution you have in
mind. Say who has the problem: a provider, a skill creator, or an agent's owner.

Some features are out of scope on purpose, so a request might be closed with an
explanation even when it's a good idea.

## What happens next

A maintainer labels each new issue within a few business days. An issue labelled
`good first issue` is a fair place to start contributing. Read
[`CONTRIBUTING.md`](CONTRIBUTING.md) before you open a pull request for it.
