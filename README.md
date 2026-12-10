# Fuel delivery order workflow on Inngest (local demo)

One fuel order, from placement to invoice, written as a single durable
function. Runs entirely on your machine: no cloud account, no database.

## Run it

Three terminals, all in this folder:

```bash
npm run inngest   # 1. Inngest dev server and dashboard on http://localhost:8288
npm run app       # 2. Fastify API on http://localhost:3000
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
| `src/server.ts` | API: records the order, emits events, replies at once |
| `src/services.ts` | Fake credit check, driver pool, ERP and SMS |
| `src/db.ts` | In-memory orders and drivers |
| `scripts/demo.sh` | The three scenarios |

## Manual walk-through

```bash
curl -X POST localhost:3000/orders -H 'content-type: application/json' \
  -d '{"customerId":"cust-acme","litres":1000}'
curl -X POST localhost:3000/orders/ord-1/accept
curl -X POST localhost:3000/orders/ord-1/deliver -H 'content-type: application/json' \
  -d '{"dispensedLitres":1000}'
curl localhost:3000/orders/ord-1
```

Customers: `cust-acme` (5,000 L limit), `cust-metro` (20,000 L), `cust-blocked` (0).
Timeouts are short for the demo: 15s for driver acceptance, 3m for delivery.
Change them with `DRIVER_ACCEPT_TIMEOUT` and `DELIVERY_TIMEOUT`.
