# TypeScript prototype

```
apps/web          Next.js app: the planner UI and the API (route handlers)
packages/shared   Types, the pickup projection rules and the plan builder (used by UI and API)
packages/db       Drizzle schema, migrations (drizzle/), seeding from data/pickups.json
```

## Run locally

Needs Node 20+ and pnpm.

```sh
pnpm install
pnpm dev          # sets up and seeds the local DB, then serves http://localhost:3000
pnpm test         # planner tests
pnpm typecheck
```

Without `DATABASE_URL` the app uses PGlite, an embedded Postgres stored in `.pglite/`. Delete that folder to start over.

## Change the schema

Edit `packages/db/src/schema.ts`, then run `pnpm db:generate` and commit the new file in `packages/db/drizzle/`. `pnpm db:setup` applies migrations and seeds an empty database.

## Deploy to Vercel

1. Create a Postgres database on Neon (or from Vercel's Storage tab with the Neon integration).
2. Import the repo in Vercel and set **Root Directory** to `apps/web`. Vercel finds the pnpm workspace on its own.
   Keep **Include source files outside of the Root Directory in the Build Step** enabled (the default). The seed and the workspace packages live outside `apps/web` (`data/pickups.json`, `packages/*`).
3. Add the environment variables below. Generate `AUTH_SECRET` with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Set them for Production and Preview; the build needs `DATABASE_URL` because it runs the migrations and seed.
4. Deploy. `apps/web/vercel.json` runs `pnpm --filter @sto/db run setup` (migrations, then the seed on an empty database) before `next build`.

Before pushing: `pnpm typecheck && pnpm test && pnpm build` (all pass as of this prep), and make sure `pnpm-lock.yaml` and `data/` are committed. Node 20+ is required (Vercel's default is fine).

### Environment variables

Locally these live in `apps/web/.env.local` (gitignored; `.env.example` lists them); on Vercel in Project Settings → Environment Variables. Never commit real values.

| Variable | Needed | What it does |
|---|---|---|
| `DATABASE_URL` | Vercel | Neon connection string. Empty locally = embedded PGlite in `.pglite/` |
| `AUTH_SECRET` | yes | 32+ random characters; signs the demo sign-in cookie |
| `AI_PROVIDER` | yes | `live` for the Nebius models (`fake` is for tests only) |
| `NEBIUS_API_KEY` | yes | Nebius Token Factory key |
| `AI_MODEL_AGENT`, `AI_MODEL_AGENT_FALLBACK`, `AI_MODEL_FAST` | yes (fallback optional) | Models as `gateway:modelId` |
| `AI_LATENCY_PROFILE`, `AI_NEBIUS_REQUESTS_PER_MINUTE` | optional | Timeouts and the per-process rate limit |
| `RESEND_API_KEY`, `EMAIL_FROM` | optional | Send approved-task emails. Without a key they are only recorded in the Outbox |
| `DEMO_EMAIL_OVERRIDE` | optional | Send every email to this address, with the real recipient in the subject |
| `APP_URL` | optional | Public URL used in email links (defaults to the request origin) |

### Long runs on serverless

A planner run can take minutes. The routes that start one (chat messages, disruptions, settings, entity edits, task updates, replay) export `maxDuration = 300`, so the function outlives the response while the run finishes in `after()`. Vercel plans that cap functions below 300 s will cut a long run short; the reply is then saved as stopped.

## Checks and the live model

```sh
pnpm typecheck && pnpm test && pnpm build
pnpm --filter @sto/agent smoke          # one live model call: tool call + final text, latency, tokens
pnpm --filter @sto/web agent:golden     # live golden conversations (docs/10); GOLDEN_ONLY=first-breach,hindi for some
```

Agent runs (steps, tools, time, tokens, thumbs) show on `/runs` for the manager.

## API

The full route list and payloads are in [docs/03-architecture.md](docs/03-architecture.md) and [docs/06-tools.md](docs/06-tools.md). Every `/api/*` route needs the sign-in cookie (`POST /api/session`).

## AI provider (Nebius)

Nebius Token Factory, OpenAI-compatible, base URL `https://api.tokenfactory.nebius.com/v1`. Reference, model choices and rules: [docs/09-ai-provider.md](docs/09-ai-provider.md).
