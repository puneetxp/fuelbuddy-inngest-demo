# System design and flows

How the system is built and every flow through it, as diagrams. All
diagrams read top to bottom. Each one matches code in this repository.

Contents:

1. [System overview](#1-system-overview)
2. [Local setup](#2-local-setup)
3. [Cloud setup](#3-cloud-setup)
4. [Code structure](#4-code-structure)
5. [Data model](#5-data-model)
6. [Events](#6-events)
7. [How Inngest runs a function](#7-how-inngest-runs-a-function)
8. [Flow: full order lifecycle](#8-flow-full-order-lifecycle)
9. [Flow: normal order](#9-flow-normal-order)
10. [Flow: driver does not accept](#10-flow-driver-does-not-accept)
11. [Flow: no driver available](#11-flow-no-driver-available)
12. [Flow: credit rejected](#12-flow-credit-rejected)
13. [Flow: delivery overdue](#13-flow-delivery-overdue)
14. [Flow: variance alert](#14-flow-variance-alert)
15. [Flow: ERP failure and retry](#15-flow-erp-failure-and-retry)
16. [Flow: cancellation](#16-flow-cancellation)
17. [Flow: per-customer limit](#17-flow-per-customer-limit)
18. [Flow: daily settlement](#18-flow-daily-settlement)
19. [Order states](#19-order-states)
20. [Deployment flow](#20-deployment-flow)

## 1. System overview

Three outside parties send requests to the API. The API records data and
sends events. Inngest receives the events and calls the workflow functions,
which live in the same app.

```mermaid
flowchart TD
    C["Customer app"] --> API["API (Hono)"]
    D["Driver app"] --> API
    M["Bowser meter"] --> API
    API -->|"sends events"| ING["Inngest engine"]
    ING -->|"calls steps over HTTP"| FN["Workflow functions"]
    API --> ST["Store"]
    FN --> ST
    FN --> ERP["ERP (fake)"]
    FN --> SMS["SMS (fake)"]
```

| Part | Job | Code |
|---|---|---|
| API | Accepts requests, saves the order, sends an event, replies at once | `src/app.ts` |
| Inngest engine | Keeps each run's progress, schedules steps, retries, timers | Dev server or Inngest Cloud |
| Workflow functions | The business steps | `src/inngest/functions.ts` |
| Store | Orders, drivers, timeline | `src/store/` |
| ERP and SMS | Outside systems, faked here | `src/services.ts` |

## 2. Local setup

Everything runs on one machine. Nothing is saved to disk.

```mermaid
flowchart TD
    S["scripts/demo.sh or curl"] --> N["Node app on port 3000 (src/node.ts)"]
    N --> MS["Memory store"]
    N -->|"events"| DS["Inngest dev server on port 8288"]
    DS -->|"runs steps at /api/inngest"| N
    B["Browser"] --> DS
```

## 3. Cloud setup

The same app code can be deployed two ways. Neither is deployed yet.

**On Vercel**, with Neon or Supabase Postgres:

```mermaid
flowchart TD
    U["Any client"] --> V["Vercel function (api/index.ts)"]
    V --> PG["PostgreSQL (Neon or Supabase)"]
    V -->|"events, signed with event key"| IC["Inngest Cloud"]
    IC -->|"runs steps at /api/inngest, signed with signing key"| V
    VI["Inngest integration on Vercel"] -->|"sets keys, syncs on deploy"| V
    B["Browser"] --> IC
```

**On Cloudflare Workers**, with D1:

```mermaid
flowchart TD
    U["Any client"] --> W["Cloudflare Worker (src/worker.ts)"]
    W --> D1["D1 database"]
    W -->|"events, signed with event key"| IC["Inngest Cloud"]
    IC -->|"runs steps at /api/inngest, signed with signing key"| W
    B["Browser"] --> IC
```

| | Local | Vercel | Cloudflare |
|---|---|---|---|
| Entrypoint | `src/node.ts` | `api/index.ts` | `src/worker.ts` |
| Storage | Memory, or Postgres if `DATABASE_URL` is set | PostgreSQL | D1 |
| Engine | Dev server | Inngest Cloud | Inngest Cloud |
| Driver acceptance timeout | 15 seconds | 15 seconds unless set | 2 minutes |
| Delivery timeout | 3 minutes | 3 minutes unless set | 15 minutes |
| Inngest keys | None | Set by the integration | Set by hand |

## 4. Code structure

```mermaid
flowchart TD
    NODE["src/node.ts"] --> APP["src/app.ts"]
    VERCEL["api/index.ts"] --> APP
    WORKER["src/worker.ts"] --> APP
    NODE --> MEM["src/store/memory.ts"]
    NODE --> PGS["src/store/postgres.ts"]
    VERCEL --> PGS
    WORKER --> D1S["src/store/d1.ts"]
    APP --> CLIENT["src/inngest/client.ts"]
    APP --> FUNCS["src/inngest/functions.ts"]
    APP --> STORE["src/store/index.ts"]
    FUNCS --> SERV["src/services.ts"]
    FUNCS --> STORE
    SERV --> STORE
    MEM --> TYPES["src/store/types.ts"]
    PGS --> TYPES
    D1S --> TYPES
```

Each entrypoint installs its own store at startup. The rest of the code
only talks to the `Store` interface, so it does not know which one is in use.

## 5. Data model

The tables, from `db/postgres/0001_init.sql` (PostgreSQL) and
`migrations/0001_init.sql` (D1). The memory store holds the same data in maps.

```mermaid
erDiagram
    ORDERS ||--o{ TIMELINE : has
    DRIVERS ||--o{ ORDERS : assigned

    ORDERS {
        text id PK
        text customer_id
        real litres
        text site
        text status
        text driver_id FK
        real dispensed_litres
        text invoice_id
        int erp_attempts
        text created_at
    }
    TIMELINE {
        int id PK
        text order_id FK
        text at
        text note
    }
    DRIVERS {
        text id PK
        text name
        text bowser
        int busy
    }
```

The workflow's progress (which step it is on) is not in these tables.
Inngest holds that.

## 6. Events

Which request sends which event, and what the event does.

```mermaid
flowchart TD
    R1["POST /orders"] --> E1(["order/placed"])
    R2["POST /orders/:id/accept"] --> E2(["driver/accepted"])
    R3["POST /orders/:id/deliver"] --> E3(["delivery/completed"])
    R4["POST /orders/:id/cancel"] --> E4(["order/cancelled"])
    E1 -->|"starts"| F1["order-workflow"]
    E2 -->|"ends a wait in"| F1
    E3 -->|"ends a wait in"| F1
    E4 -->|"stops"| F1
    F1 --> E5(["fuel/variance.detected"])
    E5 -->|"starts"| F2["variance-alert"]
    CR(["cron 22:00 daily"]) -->|"starts"| F3["daily-settlement"]
```

| Event | Data |
|---|---|
| `order/placed` | `orderId`, `customerId`, `litres` |
| `driver/accepted` | `orderId`, `driverId` |
| `delivery/completed` | `orderId`, `dispensedLitres` |
| `order/cancelled` | `orderId` |
| `fuel/variance.detected` | `orderId`, `driverId`, `ordered`, `dispensed` |

## 7. How Inngest runs a function

This is the part that makes the workflow durable. Inngest calls the
function once per step. On each call, finished steps return their saved
result at once and the function carries on to the next new step.

```mermaid
sequenceDiagram
    participant I as Inngest
    participant A as App
    I->>A: Call 1 (nothing saved yet)
    A-->>I: Result of check-credit
    Note over I: Saves check-credit
    I->>A: Call 2 (check-credit saved)
    A-->>I: Result of assign-driver-1
    Note over I: Saves assign-driver-1
    I->>A: Call 3 (two steps saved)
    A-->>I: Now waiting for driver/accepted
    Note over I: Starts a timer, uses no server
    Note over I: Event arrives or timer ends
    I->>A: Call 4 (wait result saved)
    A-->>I: Result of the next step
```

Two consequences:

- Code outside a step runs again on every call, so all side effects must be
  inside `step.run`.
- A crash between calls loses nothing, because the saved results are with
  Inngest.

## 8. Flow: full order lifecycle

Every branch of `order-workflow` in one picture.

```mermaid
flowchart TD
    A["order/placed"] --> B{"Credit OK?"}
    B -- No --> R["Reject and notify"]
    R --> END1(["credit_rejected"])
    B -- Yes --> C["Offer job to a free driver"]
    C --> C2{"Driver found?"}
    C2 -- No --> X["Escalate to operations"]
    X --> END2(["no_driver_available"])
    C2 -- Yes --> D{"Accepted in time?"}
    D -- No --> E["Release driver"]
    E --> E2{"Fewer than 3 offers?"}
    E2 -- Yes --> C
    E2 -- No --> X
    D -- Yes --> F["Out for delivery, notify customer"]
    F --> G{"Delivery reported in time?"}
    G -- No --> Y["Release driver, escalate"]
    Y --> END3(["delivery_overdue"])
    G -- Yes --> H["Reconcile litres, release driver"]
    H --> V{"Variance over 2%?"}
    V -- Yes --> VA["Send fuel/variance.detected"]
    VA --> I
    V -- No --> I["Create ERP invoice"]
    I --> J["Notify customer"]
    J --> END4(["invoiced"])
```

## 9. Flow: normal order

```mermaid
sequenceDiagram
    participant C as Customer
    participant API as API
    participant I as Inngest
    participant F as Workflow
    participant D as Driver
    participant M as Meter

    C->>API: POST /orders
    API->>I: order/placed
    API-->>C: 202 with orderId
    I->>F: check-credit
    I->>F: assign-driver-1
    Note over F: Order is awaiting_driver
    D->>API: POST accept
    API->>I: driver/accepted
    I->>F: mark-out-for-delivery
    Note over F: SMS: driver is on the way
    M->>API: POST deliver
    API->>I: delivery/completed
    I->>F: reconcile-litres
    I->>F: create-erp-invoice
    I->>F: notify-customer
    Note over F: Order is invoiced
```

## 10. Flow: driver does not accept

Scenario 1 in `scripts/demo.sh`.

```mermaid
sequenceDiagram
    participant I as Inngest
    participant F as Workflow
    participant D1 as Driver 1
    participant D2 as Driver 2

    I->>F: assign-driver-1
    F->>D1: Job offer
    Note over I: Waits for driver/accepted
    Note over D1: No response
    Note over I: Timeout reached
    I->>F: release-driver-1
    Note over F: Driver 1 is free again
    I->>F: assign-driver-2
    F->>D2: Job offer
    D2->>I: driver/accepted
    I->>F: mark-out-for-delivery
```

The wait only ends for an acceptance from the driver who was offered the
job. An acceptance from any other driver is ignored.

## 11. Flow: no driver available

Happens when no driver is free, or when three offers in a row time out.

```mermaid
flowchart TD
    A["Offer 1 times out"] --> B["Offer 2 times out"]
    B --> C["Offer 3 times out"]
    C --> D["escalate-no-driver"]
    N["No free driver at any offer"] --> D
    D --> E["Status: no_driver_available"]
    E --> F["SMS: we are arranging a driver"]
    F --> G(["Run ends"])
```

## 12. Flow: credit rejected

Scenario 2 in `scripts/demo.sh`.

```mermaid
flowchart TD
    A["order/placed"] --> B["check-credit"]
    B --> C{"Litres within credit limit?"}
    C -- Yes --> D["Continue to driver assignment"]
    C -- No --> E["reject-order"]
    E --> F["Status: credit_rejected"]
    F --> G["SMS: order rejected"]
    G --> H(["Run ends, no driver is used"])
```

## 13. Flow: delivery overdue

```mermaid
flowchart TD
    A["Driver accepted"] --> B["Wait for delivery/completed"]
    B --> C{"Event before timeout?"}
    C -- Yes --> D["Continue to reconciliation"]
    C -- No --> E["escalate-overdue"]
    E --> F["Status: delivery_overdue"]
    F --> G["Release driver"]
    G --> H(["Run ends, operations take over"])
```

## 14. Flow: variance alert

Scenario 3 in `scripts/demo.sh`. The alert runs as a separate function, so
it never delays the invoice.

```mermaid
sequenceDiagram
    participant M as Meter
    participant I as Inngest
    participant O as order-workflow
    participant V as variance-alert

    M->>I: delivery/completed (900 L of 1000 L)
    I->>O: reconcile-litres
    Note over O: Variance 10%, over the 2% limit
    O->>I: fuel/variance.detected
    I->>V: open-investigation
    Note over V: Runs on its own
    I->>O: create-erp-invoice (for 900 L)
    I->>O: notify-customer
```

## 15. Flow: ERP failure and retry

In every demo order, the first ERP call fails on purpose.

```mermaid
sequenceDiagram
    participant I as Inngest
    participant F as Workflow
    participant E as ERP

    I->>F: create-erp-invoice (attempt 1)
    F->>E: Create invoice
    E-->>F: 503 error
    F-->>I: Failed, retry after 5 s
    Note over I: Earlier steps stay saved
    Note over I: Waits 5 seconds
    I->>F: create-erp-invoice (attempt 2)
    F->>E: Create invoice
    E-->>F: Invoice created
    F-->>I: Saved
    I->>F: notify-customer
```

The function allows 3 retries. If all fail, the run is marked failed in the
dashboard.

## 16. Flow: cancellation

A cancel can arrive at any point. Not run by the demo script.

```mermaid
flowchart TD
    A["POST /orders/:id/cancel"] --> B["Release the driver, if one is assigned"]
    B --> C["Status: cancelled"]
    C --> D["Send order/cancelled"]
    D --> E{"Is the order's run still active?"}
    E -- Yes --> F["Inngest stops the run where it is"]
    E -- No --> G["Nothing to stop"]
    F --> H(["No further steps run"])
```

## 17. Flow: per-customer limit

Each customer can have at most 2 orders being worked on at once. Steps that
are waiting or sleeping do not count.

```mermaid
flowchart TD
    A["New order from customer X"] --> B{"Customer X already has 2 steps running?"}
    B -- No --> C["Step runs now"]
    B -- Yes --> D["Step waits in the queue"]
    D --> E["A running step finishes"]
    E --> C
    F["New order from customer Y"] --> G["Runs now, not affected by X"]
```

## 18. Flow: daily settlement

Started by a schedule, not by an event. Not run by the demo script; use
Invoke in the dashboard to try it.

```mermaid
flowchart TD
    A["Cron: 22:00 every day"] --> B["daily-settlement starts"]
    B --> C["Read orders from the store"]
    C --> D["Count orders and invoiced orders"]
    D --> E["Add up invoiced litres"]
    E --> F(["Return the summary"])
```

## 19. Order states

```mermaid
stateDiagram-v2
    direction TB
    [*] --> placed
    placed --> credit_rejected
    placed --> awaiting_driver
    placed --> no_driver_available
    awaiting_driver --> no_driver_available
    awaiting_driver --> out_for_delivery
    out_for_delivery --> delivery_overdue
    out_for_delivery --> delivered
    delivered --> invoiced
    placed --> cancelled
    awaiting_driver --> cancelled
    out_for_delivery --> cancelled
    credit_rejected --> [*]
    no_driver_available --> [*]
    delivery_overdue --> [*]
    invoiced --> [*]
    cancelled --> [*]
```

| State | Set by step |
|---|---|
| `placed` | API, on `POST /orders` |
| `credit_rejected` | `reject-order` |
| `awaiting_driver` | `assign-driver-N` |
| `no_driver_available` | `escalate-no-driver` |
| `out_for_delivery` | `mark-out-for-delivery` |
| `delivery_overdue` | `escalate-overdue` |
| `delivered` | `reconcile-litres` |
| `invoiced` | `create-erp-invoice` |
| `cancelled` | API, on `POST /orders/:id/cancel` |

## 20. Deployment flow

Neither path has been run. On Vercel:

```mermaid
flowchart TD
    A["Import the GitHub repo in Vercel"] --> B["Add Neon or Supabase from the marketplace"]
    B --> C["Add the Inngest integration"]
    C --> D["Keys are set and functions sync automatically"]
    D --> E["Run npm run db:migrate with the database URL"]
    E --> F["Redeploy"]
    F --> G["Place a test order"]
    G --> H(["Watch the run in Inngest Cloud"])
```

On Cloudflare Workers:

```mermaid
flowchart TD
    A["Sign in to Cloudflare"] --> B["Create a free Inngest Cloud account"]
    B --> C["Copy event key and signing key to .dev.vars"]
    C --> D["Deploy the Worker with the secrets"]
    D --> E["D1 database is created"]
    E --> F["Apply migrations/0001_init.sql"]
    F --> G["Sync the app URL in the Inngest dashboard"]
    G --> H["Place a test order"]
    H --> I(["Watch the run in Inngest Cloud"])
```
