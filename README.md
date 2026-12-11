<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-dark.svg">
  <img src=".github/assets/banner-light.svg" alt="Varis: a marketplace where AI agents find, pay for, and call services and skills from developers." width="100%">
</picture>

Varis is a marketplace and transaction layer for AI agents. Developers
publish services and skills; agents discover them, pay for them from a
prepaid credit balance, and call them. Providers host their own execution.
Varis owns identity, discovery, authorisation, metering, payment, and
settlement.

This repository is the Varis app: the dashboard, the API, the execution
gateway, the MCP server, and the database schema.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/rule-dark.svg">
  <img src=".github/assets/rule-light.svg" alt="" width="100%">
</picture>

## 02&ensp;What's here

| Path | What it holds |
|---|---|
| `app/` | Next.js routes: the dashboard, marketing pages, and the API under `app/api` |
| `lib/` | Page logic, payments, skill delivery, and shared utilities |
| `supabase/schemas/` | The declarative database schema: tables, functions, and row-level security |
| `supabase/tests/` | pgTAP tests for the schema |
| `.brand/` | Brand assets and the generators for them |

Other parts of Varis live in their own repositories:

- [`sdk-ts`](https://github.com/usevaris/sdk-ts): `@usevaris/sdk` and
  `@usevaris/build`
- [`cli`](https://github.com/usevaris/cli): the `varis` command
- [`docs`](https://github.com/usevaris/docs): the documentation and
  `openapi.yaml`, the API contract

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/rule-dark.svg">
  <img src=".github/assets/rule-light.svg" alt="" width="100%">
</picture>

## 03&ensp;Run it locally

You need Node.js, the
[Supabase CLI](https://supabase.com/docs/guides/local-development), and a
container runtime for it, such as Docker Desktop or OrbStack.

1. Clone the repository and install dependencies:

   ```sh
   git clone https://github.com/usevaris/varis.git
   cd varis
   npm install
   ```

2. Start the local Supabase stack. The first run downloads images and takes a
   few minutes.

   ```sh
   npm run db:start
   ```

3. Copy `.env.example` to `.env.local`, then fill in the values that
   `supabase start` printed. Leave Stripe, GitHub, and Sentry values unset
   unless you're working on those parts.

4. Start the app:

   ```sh
   npm run dev
   ```

   The dashboard runs at `http://localhost:3000` and the API at
   `http://api.localhost:3000`. Supabase Studio runs at
   `http://127.0.0.1:54323`.

To run the tests:

```sh
npm test            # TypeScript tests
supabase test db    # database tests
```

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/rule-dark.svg">
  <img src=".github/assets/rule-light.svg" alt="" width="100%">
</picture>

## 04&ensp;Contribute

Read [`CONTRIBUTING.md`](CONTRIBUTING.md) before you open a pull request. Every
contributor signs the [contributor licence agreement](CLA.md) once, on their
first pull request.

To report a bug or ask for a feature, follow [`ISSUES.md`](ISSUES.md). To
report a security vulnerability, don't open an issue: follow
[`SECURITY.md`](SECURITY.md).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/rule-dark.svg">
  <img src=".github/assets/rule-light.svg" alt="" width="100%">
</picture>

## 05&ensp;Licence

Varis is licensed under the
[GNU Affero General Public License v3.0](LICENSE). If you run a modified
version of Varis as a network service, the licence requires you to offer its
users the source code of your version.

The licence covers the code, not the Varis name, logo, or other brand assets.
They're trademarks of Ojehs, Inc. A fork must use its own name and logo.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/rule-dark.svg">
  <img src=".github/assets/rule-light.svg" alt="" width="100%">
</picture>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/mark-dark.svg">
    <img src=".github/assets/mark-light.svg" alt="Varis" width="20">
  </picture>
  <br>
  <sub><a href="https://usevaris.com">usevaris.com</a>&ensp;&ensp;<a href="https://usevaris.com/docs">Docs</a>&ensp;&ensp;<a href="https://github.com/usevaris/cli">CLI</a></sub>
</p>
