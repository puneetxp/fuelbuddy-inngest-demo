# Fuel delivery order workflow on Inngest

One fuel order, from placement to invoice, written as a single durable
function. Runs locally with no cloud account and no database, and can be
deployed to Cloudflare Workers with a D1 database and Inngest Cloud.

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
| `src/store/` | Storage interface, with memory (local) and D1 (Workers) versions |
| `src/node.ts` | Local entrypoint: Node, memory store, Inngest dev server |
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
3. Deploy with the secrets: `npx cf deploy --secrets-file .dev.vars`.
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
