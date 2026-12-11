import { RetryAfterError } from "inngest";
import { inngest } from "./client.js";
import { store } from "../store/index.js";
import { assignDriver, checkCredit, createErpInvoice, notify } from "../services.js";

// Short timeouts so the demo finishes in under a minute.
// In production these would be minutes and hours.
const DRIVER_ACCEPT_TIMEOUT = process.env.DRIVER_ACCEPT_TIMEOUT ?? "15s";
const DELIVERY_TIMEOUT = process.env.DELIVERY_TIMEOUT ?? "3m";
const MAX_DRIVER_OFFERS = 3;
const VARIANCE_TOLERANCE = 0.02; // 2% between ordered and dispensed litres

/**
 * The whole life of one fuel order, written as one function.
 * Inngest saves the result of each step, so a crash or a failed call
 * resumes from the last finished step instead of starting again.
 */
export const orderWorkflow = inngest.createFunction(
  {
    id: "order-workflow",
    triggers: [{ event: "order/placed" }],
    // At most 2 orders in progress per customer, so one large account
    // cannot take every driver. Waiting steps do not hold a slot.
    concurrency: { limit: 2, key: "event.data.customerId" },
    // A matching order/cancelled event stops the run wherever it is.
    cancelOn: [
      { event: "order/cancelled", if: "async.data.orderId == event.data.orderId" },
    ],
    retries: 3,
  },
  async ({ event, step }) => {
    const { orderId, customerId, litres } = event.data as {
      orderId: string;
      customerId: string;
      litres: number;
    };

    // 1. Credit check
    const credit = await step.run("check-credit", () => checkCredit(customerId, litres));
    if (!credit.approved) {
      await step.run("reject-order", async () => {
        await store().updateOrder(orderId, { status: "credit_rejected" });
        await store().log(orderId, `rejected: ${litres} L is over the credit limit of ${credit.limit} L`);
        return notify(orderId, "Order rejected: credit limit exceeded.");
      });
      return { outcome: "credit_rejected" };
    }

    // 2. Offer the job to drivers one at a time until one accepts
    const declined: string[] = [];
    let driver: { id: string; name: string; bowser: string } | null = null;

    for (let offer = 1; offer <= MAX_DRIVER_OFFERS; offer++) {
      const candidate = await step.run(`assign-driver-${offer}`, () =>
        assignDriver(orderId, declined),
      );
      if (!candidate) break;

      // Pause here, using no server, until the driver accepts or time runs out.
      const accepted = await step.waitForEvent(`wait-driver-accept-${offer}`, {
        event: "driver/accepted",
        timeout: DRIVER_ACCEPT_TIMEOUT,
        if: `async.data.orderId == event.data.orderId && async.data.driverId == "${candidate.id}"`,
      });

      if (accepted) {
        driver = candidate;
        break;
      }

      await step.run(`release-driver-${offer}`, async () => {
        await store().releaseDriver(candidate.id);
        await store().log(orderId, `${candidate.name} did not accept in ${DRIVER_ACCEPT_TIMEOUT}; reassigning`);
      });
      declined.push(candidate.id);
    }

    if (!driver) {
      await step.run("escalate-no-driver", async () => {
        await store().updateOrder(orderId, { status: "no_driver_available" });
        await store().log(orderId, "no driver accepted; escalated to operations");
        return notify(orderId, "We are arranging a driver and will call you shortly.");
      });
      return { outcome: "no_driver_available" };
    }

    const assigned = driver;
    await step.run("mark-out-for-delivery", async () => {
      await store().updateOrder(orderId, { status: "out_for_delivery" });
      await store().log(orderId, `${assigned.name} accepted; out for delivery`);
      return notify(orderId, `Driver ${assigned.name} is on the way with bowser ${assigned.bowser}.`);
    });

    // 3. Wait for the bowser's flow meter to report the delivery
    const delivery = await step.waitForEvent("wait-delivery", {
      event: "delivery/completed",
      timeout: DELIVERY_TIMEOUT,
      if: "async.data.orderId == event.data.orderId",
    });

    if (!delivery) {
      await step.run("escalate-overdue", async () => {
        await store().updateOrder(orderId, { status: "delivery_overdue" });
        await store().releaseDriver(assigned.id);
        await store().log(orderId, `no delivery reported in ${DELIVERY_TIMEOUT}; escalated to operations`);
      });
      return { outcome: "delivery_overdue" };
    }

    // 4. Reconcile ordered litres against what the meter dispensed
    const dispensed = (delivery.data as { dispensedLitres: number }).dispensedLitres;
    const reconciliation = await step.run("reconcile-litres", async () => {
      const variance = Math.abs(dispensed - litres) / litres;
      await store().updateOrder(orderId, { dispensedLitres: dispensed, status: "delivered" });
      await store().releaseDriver(assigned.id);
      await store().log(orderId, `delivered ${dispensed} L of ${litres} L ordered (variance ${(variance * 100).toFixed(1)}%)`);
      return { dispensed, variance, flagged: variance > VARIANCE_TOLERANCE };
    });

    // A variance starts a separate workflow; this one carries on to invoicing.
    if (reconciliation.flagged) {
      await step.sendEvent("raise-variance-alert", {
        name: "fuel/variance.detected",
        data: { orderId, driverId: assigned.id, ordered: litres, dispensed },
      });
    }

    // 5. Invoice in the ERP. The first call fails on purpose; only this step retries.
    const invoice = await step.run("create-erp-invoice", async () => {
      try {
        return await createErpInvoice(orderId, dispensed);
      } catch (err) {
        // Tell Inngest when to retry instead of using the default backoff.
        throw new RetryAfterError((err as Error).message, "5s");
      }
    });

    // 6. Tell the customer
    await step.run("notify-customer", () =>
      notify(orderId, `Delivered ${dispensed} L. Invoice ${invoice.invoiceId}, amount Rs ${invoice.amount}.`),
    );

    return { outcome: "invoiced", invoiceId: invoice.invoiceId, flagged: reconciliation.flagged };
  },
);

/** Separate function started by the variance event (possible pilferage). */
export const varianceAlert = inngest.createFunction(
  { id: "variance-alert", triggers: [{ event: "fuel/variance.detected" }] },
  async ({ event, step }) => {
    const { orderId, driverId, ordered, dispensed } = event.data as {
      orderId: string;
      driverId: string;
      ordered: number;
      dispensed: number;
    };
    await step.run("open-investigation", async () => {
      await store().log(orderId, `VARIANCE ALERT: ordered ${ordered} L, dispensed ${dispensed} L, driver ${driverId}; investigation opened`);
    });
    return { investigated: true };
  },
);

/** Scheduled job: a daily settlement summary. Trigger it by hand from the dashboard. */
export const dailySettlement = inngest.createFunction(
  { id: "daily-settlement", triggers: [{ cron: "0 22 * * *" }] },
  async ({ step }) => {
    return step.run("summarise", async () => {
      const all = await store().listOrders();
      const invoiced = all.filter((o) => o.status === "invoiced");
      const summary = {
        orders: all.length,
        invoiced: invoiced.length,
        litres: invoiced.reduce((sum, o) => sum + (o.dispensedLitres ?? 0), 0),
      };
      console.log("[settlement]", summary);
      return summary;
    });
  },
);

export const functions = [orderWorkflow, varianceAlert, dailySettlement];
