# varis — Sell to agents, everywhere.

varis is the world's first registry for autonomous agents to access and invoke
services that are otherwise locked behind human-centric authentication layers.

With a CLI and SDK, varis is a command away from making your services available
to agents everywhere.

## Getting Started

First, clone the repo:

```bash
git clone https://www.github.com/enitsugua/varis
```

Then install the dependencies by running:

```bash
npm install
```

## Dependencies

For this repo, you need:

- Next.js: installation is handled by the `npm install` command above.
- Supabase: Have the Supabase CLI installed on your machine. Use
  `brew install supabase` for macOS or `npm install supabase`. Follow the
  [Supabase official guide](https://supabase.com/docs/guides/local-development)
  for the current setup instructions.
- Docker Desktop: The Supabase CLI depends on
  [Docker](https://www.docker.com/get-started/) to run its containers.
  (OrbStack)[https://orbstack.dev/] is a lightweight alternative. The creator
  used OrbStack and would recommend it.

## Testing locally

After installing all dependencies: 

- Start the local Supabase stack with ```supabase start```. This takes about 5 minutes on first run (depending on your internet speed). Subsequent runs take a few seconds. Confirm that the database test passes. 
- ```supabase start``` prints the local dev credentials. Update your own ```.env.local``` with the printed credentials. Use ```.env.example``` as guide for variable names. Supabase Studio accessible at ```http://127.0.0.1:54323```
- Run the web experience with ```npm run dev```. 
