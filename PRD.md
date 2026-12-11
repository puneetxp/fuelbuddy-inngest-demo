# PRD: Fuel order workflow on Inngest

Product requirements for the order-to-invoice workflow of a doorstep fuel
delivery service (a FuelBuddy-style system). The local demo in this folder
implements the core of it.

All diagrams run top to bottom, one step per box, so they can be read in order.

## 1. Problem

A fuel order is not one request. It lasts hours and depends on drivers,
bowser meters and an ERP, any of which can be slow or fail.

Built the usual way, this needs a queue, cron jobs, a status table and
hand-written retry code. Orders get stuck when a driver does not respond or
the ERP is down, and nobody can see where.

## 2. Goal

Every order reaches a clear end state (invoiced, rejected, cancelled or
escalated to operations) without manual chasing.

| Goal | Measure |
|---|---|
| No stuck orders | 100% of orders reach an end state |
| Fast driver assignment | Reassign automatically when a driver does not accept in time |
| Correct billing | Invoice the litres dispensed, not the litres ordered |
| Catch fuel loss | Flag every delivery more than 2% off the order |
| Survive failures | A failed ERP call retries by itself and never repeats earlier steps |

## 3. Users

| User | What they need |
|---|---|
| Customer (fleet or site manager) | Place an order, know when the driver is coming, get a correct invoice |
| Driver | Receive a job offer and accept it |
| Operations team | Be alerted only when automation cannot finish an order |
| Finance | Invoices in the ERP that match the meter reading |

## 4. Scope

**In scope**

- Order placement and credit check
- Driver assignment with timeout and reassignment
- Delivery confirmation from the bowser meter
- Litres reconciliation and variance alert
- ERP invoice and customer notification
- Order cancellation
- Daily settlement summary

**Out of scope**

- Route optimisation
- Raw IoT telemetry (GPS and sensor streams go to a separate pipeline)
- Payments collection
- Customer and driver mobile apps

## 5. Order lifecycle (main workflow)

```mermaid
flowchart TD
    A[Order placed] --> B{Credit OK?}
    B -- No --> R[Reject and notify customer]
    B -- Yes --> C[Offer job to a driver]
    C --> D{Accepted in time?}
    D -- No --> E{Offers left?}
    E -- Yes --> C
    E -- No --> X[Escalate: no driver]
    D -- Yes --> F[Out for delivery]
    F --> G{Delivery reported in time?}
    G -- No --> Y[Escalate: overdue]
    G -- Yes --> H[Reconcile litres]
    H --> I[Create ERP invoice]
    I --> J[Notify customer]
    J --> K[Invoiced]
```

## 6. Driver assignment detail

```mermaid
flowchart TD
    A[Pick a free driver] --> B{Driver found?}
    B -- No --> X[Escalate to operations]
    B -- Yes --> C[Send job offer]
    C --> D[Wait up to 15 s for acceptance]
    D --> E{Accepted?}
    E -- Yes --> F[Driver confirmed]
    E -- No --> G[Release driver]
    G --> H{Fewer than 3 offers made?}
    H -- Yes --> A
    H -- No --> X
```

The 15 seconds is the demo value. Production would use minutes.

## 7. Reconciliation and variance

```mermaid
flowchart TD
    A[Meter reports litres dispensed] --> B[Compare with litres ordered]
    B --> C{Difference over 2%?}
    C -- No --> E[Invoice dispensed litres]
    C -- Yes --> D[Send variance event]
    D --> E
    D --> F[Variance workflow opens investigation]
```

The variance alert runs as its own workflow, so an investigation never
delays the invoice.

## 8. Failure and retry

```mermaid
flowchart TD
    A[Step: create ERP invoice] --> B{ERP responds?}
    B -- Yes --> C[Save result and continue]
    B -- No --> D[Wait 5 s]
    D --> E{Retries left?}
    E -- Yes --> A
    E -- No --> F[Mark run failed and alert]
```

Only the failed step repeats. Credit check, assignment and reconciliation
are already saved and do not run again.

## 9. Who talks to whom

```mermaid
sequenceDiagram
    participant C as Customer
    participant API as API
    participant I as Inngest
    participant D as Driver
    participant M as Bowser meter
    participant ERP as ERP

    C->>API: Place order
    API->>I: order/placed
    API-->>C: Accepted (202)
    I->>API: Run credit check
    I->>API: Run assign driver
    API->>D: Job offer
    D->>API: Accept
    API->>I: driver/accepted
    M->>API: Litres dispensed
    API->>I: delivery/completed
    I->>API: Run reconcile
    I->>API: Run create invoice
    API->>ERP: Invoice
    I->>API: Run notify
    API->>C: SMS with invoice
```

The API replies to the customer at once. Inngest then calls the API back to
run each step.

## 10. System layout

```mermaid
flowchart TD
    A[Customer app] --> D[API]
    B[Driver app] --> D
    C[Bowser meter] --> D
    D --> E[Inngest engine]
    E --> F[Workflow functions]
    F --> G[Database]
    F --> H[ERP]
    F --> I[SMS gateway]
```

## 11. Order states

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

## 12. Events

| Event | Sent by | Effect |
|---|---|---|
| `order/placed` | API, when a customer orders | Starts the order workflow |
| `driver/accepted` | API, from the driver app | Ends the wait for acceptance |
| `delivery/completed` | API, from the bowser meter | Ends the wait for delivery |
| `order/cancelled` | API, from the customer | Stops the workflow wherever it is |
| `fuel/variance.detected` | Order workflow | Starts the variance workflow |

## 13. Functional requirements

| # | Requirement | Inngest feature |
|---|---|---|
| F1 | Reject orders over the customer's credit limit | `step.run`, early return |
| F2 | Offer the job to up to 3 drivers, one at a time | Loop of steps |
| F3 | Reassign if a driver does not accept in time | `step.waitForEvent` with timeout |
| F4 | Escalate if no driver accepts or delivery is overdue | Timeout branch |
| F5 | Invoice the dispensed litres | Step result passed to the next step |
| F6 | Flag variance above 2% without delaying the invoice | `step.sendEvent` to a second function |
| F7 | Retry a failed ERP call without repeating earlier steps | Per-step retry, `RetryAfterError` |
| F8 | Let a customer cancel at any point | `cancelOn` |
| F9 | Limit each customer to 2 orders in progress | `concurrency` with a key |
| F10 | Produce a daily settlement summary | `cron` trigger |

## 14. Non-functional requirements

| Area | Requirement |
|---|---|
| Reliability | A server restart must not lose or repeat any step |
| Visibility | Operations can see the current step of any order |
| Response time | Order placement replies without waiting for the workflow |
| Idempotency | Invoice creation must be safe to retry (same order, same invoice) |
| Limits | Under 1,000 steps per run and 4 MiB per step result |

## 15. Delivery plan (waterfall)

```mermaid
flowchart TD
    A[1. Requirements: this document] --> B[2. Design: events, states, steps]
    B --> C[3. Build: workflow and API]
    C --> D[4. Test: scenarios and failure cases]
    D --> E[5. Deploy: app on own server, Inngest Cloud]
    E --> F[6. Operate: monitor runs, tune timeouts]
```

| Phase | Output | Status in the demo |
|---|---|---|
| 1. Requirements | This PRD | Done |
| 2. Design | Events, states and step list (sections 5 to 12) | Done |
| 3. Build | `src/inngest/functions.ts`, `src/app.ts` | Done |
| 4. Test | `scripts/demo.sh` plays 3 scenarios | Partly: cancel, no-driver, overdue and cron are not run |
| 5. Deploy | Cloudflare Workers with D1 and Inngest Cloud; real ERP and SMS | Code ready, not deployed |
| 6. Operate | Alerts and dashboards | Not started |

## 16. Risks

| Risk | Mitigation |
|---|---|
| An event arrives before the workflow starts waiting for it | Emit acceptance and delivery events only after the offer exists; check state before waiting |
| ERP creates a duplicate invoice on retry | Use the order ID as the invoice key |
| Cost grows with step count | Keep steps coarse; each step is billed as an execution |
| Dependence on a hosted engine | Function code is unchanged if moved to a self-hosted Inngest |
| Sensor data volume | Keep raw telemetry out of Inngest; send only business events |
