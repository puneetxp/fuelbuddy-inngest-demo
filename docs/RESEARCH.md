# Research notes: Inngest for a FuelBuddy-style system

Background research behind this demo, gathered on 10 and 11 December 2026.
Each section says where the facts came from and what could not be confirmed.

## 1. The question

"Inngest" was given as an interview prompt for a system like FuelBuddy's.
The task was to work out what Inngest is, why it would be used, and to show
it working.

Three similar terms came up and are easy to confuse:

| Term | What it is |
|---|---|
| **Inngest** (inngest.com) | A product for running reliable multi-step background workflows in code |
| **Ingestion automation** | A general practice: automatically collecting and loading data from many sources |
| **Ingest** (ingest.com and others) | Unrelated companies that share the name |

If the original wording was "ingestion", the question was about data
pipelines, not about this product. Section 8 covers that reading.

## 2. FuelBuddy, the company

| Topic | Finding |
|---|---|
| Business | App-based doorstep diesel delivery, mostly B2B (fleets, generators, construction, industry) |
| Start | Pilot in Rewari, Haryana, in 2018 |
| Supply | Buys diesel from IOCL, BPCL and HPCL; delivers with its own bowser trucks |
| Technology pitch | IoT and cloud monitoring of quantity, to prevent pilferage and adulteration |
| Growth | Acquired MyPetrolPump in 2021; the combined business covered 30 cities |
| Markets | India, UAE, Mozambique, Zambia, Zimbabwe, Nigeria |
| Revenue | One 2026 article reports about Rs 830 crore in India, about a quarter of the total (self-reported) |
| Direction | "Power-as-a-service": customers pay for energy consumed, not fuel bought |
| Competitors | Pepfuels, The Fuel Delivery, Repos Energy |
| Regulation | Mobile fuel delivery is allowed for commercial use; some petroleum dealers have disputed its legality |

**Tech stack, from job listings:** Node.js with Fastify, TypeScript,
PostgreSQL, Hasura GraphQL, Vue 3, React Native, ERPNext, and Google Cloud
(Cloud Functions, Kubernetes, BigQuery).

**Systems they build:** dispatch planning, dashboards, payments and tracking,
for customers, drivers and operations teams.

**Not confirmed:**

- No source says FuelBuddy uses Inngest.
- The full job postings could not be read (removed or blocked), so the stack
  comes from search summaries of those listings.
- Revenue and strategy figures are self-reported or from a single article.

## 3. What Inngest is

Inngest is a durable workflow engine. A long, multi-step business process is
written as one ordinary function, and Inngest makes sure it finishes even if
servers crash, calls fail, or the process must wait hours for something.

How it works:

1. The app sends an **event**, such as `order/placed`.
2. Inngest calls a **function** in the app over HTTP.
3. The function is split into named **steps**. The result of each finished
   step is saved.
4. If a step fails, only that step retries. If the server crashes, the run
   resumes from the last finished step.

In plain words, it is a supervisor holding a checklist for every order: it
ticks off finished steps, retries failed ones, waits when it has to, and
shows where every order is.

## 4. Why it fits a fuel delivery system

A fuel order is a process that lasts hours and depends on drivers, bowser
meters and an ERP.

| Need | Without Inngest | With Inngest |
|---|---|---|
| Run work in the background | A queue plus worker processes | `step.run` |
| Retry a failed ERP call | Custom retry code per call | Automatic, per step |
| Wait for the driver, with a time limit | A status column plus a polling cron job | `step.waitForEvent` with `timeout` |
| Survive a crash mid-order | A state table and recovery logic | Built in |
| Stop one big customer blocking others | Custom queue partitioning | `concurrency` with a key |
| See where an order is stuck | Search the logs | Dashboard shows every step |

Workflows it could run in such a system:

| Workflow | How |
|---|---|
| Order to delivery | One function per order (this demo) |
| Driver does not respond | Wait with a timeout, then reassign |
| Dispense reconciliation | Compare meter litres with the order; flag a mismatch as possible pilferage |
| ERP sync | Invoices and stock entries as steps that retry when the ERP is down |
| Payments and credit | Wait days for a payment event, send reminders, then suspend credit |
| Recurring orders | Cron-triggered functions for fleet customers |
| Database changes | Hasura event triggers can send events that start workflows |

## 5. Compared with other tools

The idea is not unique to Inngest. What differs is how much must be built
and run.

| Tool | What it is | Difference from Inngest |
|---|---|---|
| BullMQ, RabbitMQ | Job queues | Run single jobs well; multi-step state, waiting and timeouts are built by hand, and Redis and workers must be run |
| Temporal | Durable workflows, older and more powerful | Needs a Temporal cluster and always-on worker programs |
| AWS Step Functions | Workflows as JSON definitions | Not written as code; tied to AWS |
| Cloudflare Workflows | Durable steps inside Workers | Tied to Cloudflare; a natural alternative now that this demo runs on Workers |
| Trigger.dev | Very similar product | Job code runs on their workers, not inside the app |
| n8n, Zapier | No-code automation | Good for connecting tools; weak for core logic that needs tests and review |

Inngest's own points:

1. **Nothing extra to run.** Steps live in the normal web app and Inngest
   calls them over HTTP. No worker processes, no Redis. This is why it runs
   on serverless platforms such as Cloudflare Workers and Vercel.
2. **Events start everything.** Any number of functions can react to one
   event, and waiting for another event is one line.
3. **Traffic rules built in.** Concurrency per key, throttling, rate
   limiting, debounce, batching and priority are configuration.

The honest summary: the same order flow could be built with BullMQ or
Temporal. The reason to choose Inngest is less infrastructure and less code.

## 6. Limits and traps

| Trap | Detail |
|---|---|
| It is not a queue or message broker | Functions are re-invoked per step over HTTP |
| Wrong for raw IoT telemetry | Sensor streams belong in a streaming pipeline; only business events such as "dispense completed" should reach Inngest |
| Not for instant responses | The API replies at once; the workflow runs behind it |
| Cost counts every step | A function with 5 steps uses 6 executions |
| Event timing race | Community sources say `waitForEvent` only catches events sent after the wait starts. The official reference neither confirms nor denies it, and there is no lookback option, so design as if it is true |
| Events before registration | In local testing, an event sent before the dev server had registered the app's functions started no run |
| Hard limits | 1,000 steps per function; 4 MiB per step result; 32 MiB of state per run; step timeout up to 2 hours |
| Run length | Capped by plan: 30 days (Free), 90 days (Pro), 366 days (Business) |

## 7. Product facts

**Pricing (from the pricing page, December 2026)**

| Plan | Price | Executions included | Concurrent steps | Then |
|---|---|---|---|---|
| Free | $0 | 50,000 a month | 5 | No overage |
| Pro | From $99 a month | 1,000,000 a month | 100 | $50 per extra 1M |
| Business | From $499 a month | 10,000,000 a month | 500 | $25 per extra 1M |
| Enterprise | Custom | | | |

The pricing page's FAQ gives a different Pro overage range from its table;
the table is used here.

**Rough cost for fuel delivery** (estimate: about 8 executions per order)

| Orders per day | Executions per month | Plan |
|---|---|---|
| 200 | about 48,000 | Free |
| 1,000 | about 240,000 | Pro |
| 4,000 | about 960,000 | Pro |
| 10,000 | about 2,400,000 | Pro plus about $70 overage |

**SDKs:** TypeScript/JavaScript, Python, Go and Kotlin. The JavaScript SDK
(v4.27 here) ships adapters for Fastify, Hono, Express, Next.js, Cloudflare
and others.

**Licence:** the server is under the Server Side Public License v1.0, which
is source-available, not OSI open source. Self-hosting for a company's own
use is allowed. Offering Inngest itself as a hosted service to others
requires releasing the whole service stack under the same licence. The
licence file also grants Apache 2.0 on "the third anniversary of the date we
make the Software available". The SDK licence was not confirmed.

**Self-hosting:** supported with a single binary (`inngest start`). It uses
SQLite and in-memory Redis by default, with Postgres and Redis for scale.
Inngest does not guarantee support for self-hosted instances.

## 8. If the question meant "ingestion automation"

Data ingestion automation means collecting data from many sources and
loading it into one place without manual work: collect, validate,
transform, load, monitor.

For a fuel delivery business the sources would be:

| Source | Data |
|---|---|
| Bowser IoT devices | Litres dispensed, tank level, GPS, nozzle events |
| Driver app | Delivery confirmations, photos, signatures |
| Oil company depots | Loading receipts and daily prices |
| Payment gateways and banks | Payment confirmations and settlements |
| ERP | Invoices, credit and stock entries |
| Customer systems | Bulk orders by file or API |

Inngest could run the event-driven parts (scheduled pulls, webhooks,
retries). High-volume sensor streams need a streaming pipeline such as
Pub/Sub into BigQuery.

## 9. Decisions made for this demo

| Decision | Choice | Reason |
|---|---|---|
| Language | TypeScript | Best-supported SDK; matches FuelBuddy's stack |
| Web framework | Hono | Runs on both Node and Cloudflare Workers. The first version used Fastify, which does not run on Workers |
| Engine, local | Inngest dev server | Free, offline, no account |
| Engine, deployed | Inngest Cloud free plan | A deployed app cannot reach a local dev server; the engine is the part that must not go down |
| App hosting | Vercel and Cloudflare Workers, both supported | Cloudflare was requested first; Vercel was added because Inngest's Vercel integration sets the keys and syncs functions automatically |
| Database | Postgres (Neon or Supabase) on Vercel, D1 on Workers, memory locally | Serverless platforms keep no memory between requests |
| Postgres driver | `postgres` with one connection string | Works with Neon, Supabase and any Postgres; prepared statements off for pooled connections |
| Self-hosting the engine | Not chosen | Worth it only for data residency, very high volume, or a no-external-dependency rule |

## 10. Status

| Item | State |
|---|---|
| Local demo, three scenarios | Run and passing |
| Cancel, no-driver, overdue branches and the cron job | In the code, not run |
| PostgreSQL store | Verified live on Neon Postgres (`neon-aero-lighthouse`) with credit-rejection and full delivery-to-invoice flows (also passes against local PGlite) |
| Vercel entrypoint | Live and verified at `https://fuelbuddy-inngest-demo.vercel.app` (CORS enabled for browser frontends) |
| Vercel deploy | Deployed & verified live on Vercel Hobby + Neon Postgres Free + Inngest Cloud Production (`fuel-delivery-demo`) |
| Live UI (v0) | Published and verified at `https://fuelbuddy-mu.vercel.app/` connected to the live REST API |
| Cloudflare deploy build | Passes as a dry run |
| Cloudflare deploy | Not done: needs a Cloudflare login and Inngest Cloud keys |
| D1 store | Written, not run against a real database |
| Mermaid diagrams in `PRD.md` | Not viewed rendered |

## Sources

- [FuelBuddy on CB Insights](https://www.cbinsights.com/company/fuelbuddy)
- [YourStory: on-demand fuel delivery startups](https://yourstory.com/2022/06/on-demand-fuel-delivery-fuelbuddy-humsafar-reposenergy-pepfuels)
- [YourStory: FuelBuddy acquires MyPetrolPump](https://yourstory.com/2021/05/fuelbuddy-acquires-on-demand-fuel-delivery-startup-mypetrolpump/amp)
- [Autocar Pro: AI is helping FuelBuddy acquire and retain customers](https://www.autocarpro.in/NEWS/ai-is-helping-fuelbuddy-acquire-and-retain-customers-sunil-maddala-132493)
- [Entrepreneur India: Fuel e-commerce in India](https://india.entrepreneur.com/news-and-trends/fuel-e-commerce-in-india-an-overview/431256)
- [Hirist: FuelBuddy full stack developer](https://www.hirist.tech/j/fuelbuddy-full-stack-developer-nodejs-reactjs-1532639)
- [Foundit: FuelBuddy lead software engineer](https://www.foundit.in/job/fuelbuddy-lead-software-engineer-full-stack-fuelbuddy-gurugram-50072925)
- [Inngest pricing](https://www.inngest.com/pricing)
- [Inngest flow control guide](https://www.inngest.com/docs/guides/flow-control)
- [Inngest usage limits](https://www.inngest.com/docs/usage-limits/inngest)
- [Inngest self-hosting](https://www.inngest.com/docs/self-hosting)
- [Inngest waitForEvent reference](https://www.inngest.com/docs/reference/functions/step-wait-for-event)
- [Inngest LICENSE.md](https://raw.githubusercontent.com/inngest/inngest/main/LICENSE.md)
- [Cloudflare cf CLI: projects](https://developers.cloudflare.com/cf/projects/)
- [Inngest docs: Vercel deployment](https://www.inngest.com/docs/deploy/vercel)
- [Inngest blog: Vercel integration](https://www.inngest.com/blog/vercel-integration)
- [Vercel marketplace: Inngest](https://vercel.com/marketplace/inngest/account)
