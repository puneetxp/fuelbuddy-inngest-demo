# Fuel delivery order workflow on Inngest

One fuel order, from placement to invoice, written as a single durable
function. Runs locally with no cloud account and no database, and can be
deployed to Cloudflare Workers with a D1 database and Inngest Cloud.

## Run it locally

Three terminals, all in this folder:

```bash
npm run inngest   # 1. Inngest dev server and dashboard on http://localhost:8288
npm run app       # 2. API (Hono on Node) on http://localhost:3000
npm run demo      # 3. plays three scenarios (about 40 seconds)
```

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
| `PRD.md` | Requirements and diagrams |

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
2. Put the two keys from the Inngest Cloud dashboard in a file named
   `.dev.vars` (ignored by git):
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
