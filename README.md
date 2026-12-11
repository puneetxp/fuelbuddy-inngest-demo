# Fuel delivery order workflow on Inngest

One fuel order, from placement to invoice, written as a single durable
function. Runs locally with no cloud account and no database, and can be
deployed to Vercel (with Neon or Supabase Postgres) or to Cloudflare Workers
(with D1). Both use Inngest Cloud.

## Live demo

- **Interactive UI (v0):** https://fuelbuddy-mu.vercel.app/
- **Backend API (Vercel + Neon Postgres + Inngest Cloud):** https://fuelbuddy-inngest-demo.vercel.app

Quick 30-second walk-through in the live UI:
1. Click **Normal Order (1,000 L)** to pass credit check and offer the job to a free driver.
2. Click **Driver: Accept Job** to move the order to *Out for Delivery*.
3. Click **Short Delivery -10% (Triggers Variance Alert)** to log a 10% variance alert via `step.sendEvent`, survive a simulated ERP `503` on attempt 1, retry automatically on attempt 2, invoice for the `900 L` dispensed, and free the driver.

## Why Inngest

A fuel order is not one request. It lasts hours and depends on drivers,
bowser meters and an ERP, any of which can be slow or fail.

Inngest acts as a supervisor with a checklist for every order. It saves the
result of each finished step, retries only the step that failed, waits when
the process has to wait, and shows where every order is.

| Need | Without Inngest | With Inngest |
|---|---|---|
| Retry a failed ERP call | Custom retry code per call | Automatic, per step |
| Wait for the driver, with a time limit | Status column plus a polling cron job | `step.waitForEvent` with `timeout` |
| Survive a crash mid-order | State table and recovery logic | Built in |
| Limit orders in progress per customer | Custom queue partitioning | `concurrency` with a key |
| See where an order is stuck | Search the logs | Dashboard shows every step |

The same flow could be built with a queue such as BullMQ or with Temporal.
The reason to choose Inngest is that there is nothing extra to run: the steps
live in the normal web app and Inngest calls them over HTTP.

It is the wrong tool for raw sensor streams and for work that must answer
within a request. Its cost counts every step, and its server licence is
source-available, not fully open source.

## Documents

| File | Contents |
|---|---|
| [`docs/RESEARCH.md`](docs/RESEARCH.md) | All the research: FuelBuddy, Inngest facts, pricing, licence, alternatives, traps, decisions and sources |
| [`docs/SYSTEM.md`](docs/SYSTEM.md) | System design and every flow as a diagram: architecture, data model, events, each scenario, deployment |
| [`PRD.md`](PRD.md) | Requirements, events, states and diagrams |

## Run it locally

Three terminals, all in this folder:

```bash
npm run inngest   # 1. Inngest dev server and dashboard on http://localhost:8288
npm run app       # 2. API (Hono on Node) on http://localhost:3000
npm run demo      # 3. plays three scenarios (about 40 seconds)
```

Settings are optional. To change the port or timeouts, copy `.env.example`
to `.env` and edit it; `npm run app` loads it automatically.

Open http://localhost:8288 and click **Runs** to see every step, wait and retry.

## What the scenarios show

| Scenario | Inngest feature shown |
|---|---|
| 1. First driver ignores the offer, second accepts | `step.waitForEvent` with a timeout, then reassignment |
| 1. ERP returns 503 on the first invoice call | Only that step retries (`RetryAfterError`, 5s); earlier steps are not repeated |
| 2. Order over the credit limit | Early exit from a workflow |
| 3. Meter reports 900 L of 1000 L | `step.sendEvent` starts a second function (variance alert) |

Also in the code, not played by the script:

- `POST /orders/:id/cancel` stops a run mid-flight (`cancelOn`).
- At most 2 orders in progress per customer (`concurrency` with a key).
- A daily settlement job (`cron`); trigger it by hand with **Invoke** in the dashboard.

## Files

| File | Purpose |
|---|---|
| `src/inngest/functions.ts` | The workflow. Read this one first. |
| `src/app.ts` | API (Hono): records the order, emits events, replies at once |
| `src/services.ts` | Fake credit check, driver assignment, ERP and SMS |
| `src/store/` | Storage interface, with memory, PostgreSQL and D1 versions |
| `src/node.ts` | Local entrypoint: Node, Inngest dev server; memory store, or PostgreSQL if `DATABASE_URL` is set |
| `api/index.ts` | Vercel entrypoint: PostgreSQL store, Inngest Cloud |
| `vercel.json` | Sends every request to `api/index.ts` |
| `db/postgres/0001_init.sql` | PostgreSQL tables and the three seed drivers |
| `src/worker.ts` | Cloudflare Workers entrypoint: D1 store, Inngest Cloud |
| `cloudflare.config.ts` | Worker name, D1 binding and timeouts |
| `migrations/0001_init.sql` | D1 tables and the three seed drivers |
| `scripts/demo.sh` | The three scenarios |

## Manual walk-through

```bash
curl -X POST localhost:3000/orders -H 'content-type: application/json' \
  -d '{"customerId":"cust-acme","litres":1000}'
curl -X POST localhost:3000/orders/<orderId>/accept
curl -X POST localhost:3000/orders/<orderId>/deliver -H 'content-type: application/json' \
  -d '{"dispensedLitres":1000}'
curl localhost:3000/orders/<orderId>
```

Customers: `cust-acme` (5,000 L limit), `cust-metro` (20,000 L), `cust-blocked` (0).
Timeouts are short for the demo: 15s for driver acceptance, 3m for delivery.
Change them with `DRIVER_ACCEPT_TIMEOUT` and `DELIVERY_TIMEOUT`.

## Where to deploy: Vercel or Cloudflare

Both are supported. The workflow and API code are the same on each.

| | Vercel | Cloudflare Workers |
|---|---|---|
| Database | PostgreSQL: Neon or Supabase, added from the Vercel marketplace | D1, created at deploy |
| Inngest keys | Set automatically by Inngest's Vercel integration | Pasted by hand into `.dev.vars` |
| Syncing functions with Inngest | Automatic on every deploy | Once by hand in the Inngest dashboard |
| Create the tables | `npm run db:migrate` | `cf d1 migrations` |
| Entrypoint | `api/index.ts` | `src/worker.ts` |
| Local preview of the deployed form | `vercel dev` | `cf dev` |
| Tested here | Deployed & verified live on Vercel + Neon Postgres + Inngest Cloud | Build passes as a dry run; D1 store not run; not deployed |
| Free plan | Yes | Yes |
| Best when | You want the least manual Inngest setup, or already use Postgres | You already use Cloudflare, or want no separate database service |

Vercel is the simpler path for this demo, because the Inngest integration
handles the keys and the syncing. Either way a free Inngest Cloud account is
needed: a deployed app cannot use the local dev server.

## Deploy to Vercel

Status: **deployed and verified live** at https://fuelbuddy-inngest-demo.vercel.app
with Neon Postgres, Inngest Cloud Production, and the v0 UI at
https://fuelbuddy-mu.vercel.app/. Reference setup steps:

1. Import the GitHub repository at vercel.com (New Project). No build
   settings are needed; `vercel.json` handles them.
2. Add a database from the Vercel marketplace: **Neon** or **Supabase**.
   Connect it to the project. This sets `DATABASE_URL` or `POSTGRES_URL`;
   the app reads either.
3. Add the **Inngest** integration from the Vercel marketplace and link the
   project. It creates the Inngest account if needed, sets
   `INNGEST_EVENT_KEY` and `INNGEST_SIGNING_KEY`, and syncs the functions on
   every deploy.
4. Create the tables. Copy the database's connection string into `.env` as
   `DATABASE_URL`, then run `npm run db:migrate`. It is safe to run again.
5. Redeploy so the new environment variables take effect.
6. Optional: in the Vercel project settings, set `DRIVER_ACCEPT_TIMEOUT=2m`
   and `DELIVERY_TIMEOUT=15m` so there is time to respond by hand.

Notes:

- With Supabase, use the pooled connection string (port 6543). The store
  turns off prepared statements, which pooled connections need.
- If Vercel's deployment protection is on, Inngest cannot reach the app and
  the sync fails. Turn it off for production or add a bypass.
- The deployed API has no authentication. It holds only fake data.
- To try PostgreSQL locally, set `DATABASE_URL` in `.env`, run
  `npm run db:migrate`, then `npm run app`.

## Deploy to Cloudflare Workers

Status: not deployed yet. The deploy build passes as a dry run
(`npx cf deploy --dry-run`); the steps below have not been run.

Needs Node.js 22.23 or later for the `cf` CLI, a Cloudflare account, and a
free Inngest Cloud account (a deployed Worker cannot use the local dev server).

1. Sign in: `npx cf auth login`
2. Copy `.dev.vars.example` to `.dev.vars` (ignored by git) and fill in the
   two keys from the Inngest Cloud dashboard:
   ```
   INNGEST_EVENT_KEY=...
   INNGEST_SIGNING_KEY=signkey-prod-...
   ```
3. Deploy with the secrets: `npm run cf:deploy`
   (which runs `cf deploy --secrets-file .dev.vars`).
   This creates the D1 database `fuel-delivery-demo` if it does not exist.
4. Create the tables. Find the exact command with
   `npx cf cli search "apply d1 migrations"`; the SQL is in `migrations/`.
5. In the Inngest dashboard, sync the app with the URL
   `https://<your-worker-url>/api/inngest`.

Notes:

- On Workers the timeouts are 2 minutes for driver acceptance and 15 minutes
  for delivery, set in `cloudflare.config.ts`.
- The deployed API has no authentication. It holds only fake data.
- `cf dev` needs the Workers runtime, which does not start on some machines
  (for example Linux under Android). Use `npm run app` locally in that case.
