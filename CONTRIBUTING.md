# Contributing to Varis

Thanks for helping build Varis. This guide explains how to propose a change
and what a pull request needs before it can merge.

## Before you start

- **Sign the CLA.** Every contributor signs the
  [contributor licence agreement](CLA.md) once. On your first pull request, a
  bot posts a comment that explains how. A pull request can't merge until
  every author on it has signed.
- **Talk first about anything large.** For a new feature, a schema change, or
  anything that touches money, open an issue before you write code. Some
  features are out of scope on purpose, and it's better to learn that before
  you spend the time.
- **Security issues go elsewhere.** Don't fix a vulnerability in a public
  pull request. Follow [`SECURITY.md`](SECURITY.md).

## Set up

Follow **Run it locally** in the [README](README.md). Then confirm that both
test suites pass before you change anything:

```sh
npm test
supabase test db
```

## Make a change

1. Fork the repository and create a branch from `main`.
2. Make your change, with tests (see the conventions that follow).
3. Run `npm run lint`, `npm test`, and `supabase test db`.
4. Open a pull request against `main`. Describe what changed and why, and
   link the issue it resolves.

Keep each pull request to one change. A refactor goes in its own pull
request, separate from the behaviour it enables.

## Conventions

### Code

- **TypeScript and SQL only.** The app is Next.js on Vercel, with Supabase
  for Postgres and authentication.
- **This Next.js version has breaking changes.** Read the relevant guide in
  `node_modules/next/dist/docs/` before you write route or page code.
- **Reuse before you add.** Extend an existing function or utility to cover a
  new case. Add a new one only when reuse would make the existing one hard to
  follow.
- **Write the test alongside the code.** A change without a test needs a
  reason in the pull request.
- **Name things for what they do.** Page logic lives in `lib/`. Helpers for
  one API route live in that route's `_lib/` folder.

### Database

- **Edit the schema files, not migrations.** Change the files in
  `supabase/schemas/` and add pgTAP tests in `supabase/tests/`. A maintainer
  generates and reviews the migration. Don't add files to
  `supabase/migrations/`.
- Set `search_path` explicitly on every function, and never to an empty
  string.
- Prefix function arguments with `arg_` and variables with `let_`.
- A `public` function that reads or writes the `private` schema is
  `security definer` and checks membership itself.

### Money

Changes that touch credits, transactions, payouts, or Stripe get the closest
review. They must keep these rules:

- Money is an integer in its smallest unit. Never use floating-point numbers.
- Transactions are append-only. Amounts never change. A correction is a
  `reversal` row.
- Balances are derived from transactions, never stored.
- Fee rates and payout rules each live in one place. Don't copy a rate into a
  second file.
- Stripe types stay behind `lib/payments/adapter.ts`.

### Writing

- British English in prose and identifiers, except where an external
  specification fixes a name.
- Sentence-case headings, active voice, and present tense. No em dashes.
- Write "Varis", never a domain, when you mean the product.

## Commits

Write commit messages in the imperative mood, with a subject line that says
what the commit does, such as "Show skill earnings in the transactions
ledger". Keep each commit to one logical change.

## Review

A maintainer reviews each pull request, usually within a few business days.
Expect questions on anything that touches money, credentials, or the
database. Once a pull request is approved and its checks pass, a maintainer
merges it.

## Licence

By contributing, you agree that your contribution is licensed under the
[GNU Affero General Public License v3.0](LICENSE), and that Ojehs, Inc. may
also license it under other terms, as the [CLA](CLA.md) sets out.
