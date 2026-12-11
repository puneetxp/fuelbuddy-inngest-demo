import { Hono } from "hono";
import { cors } from "hono/cors";
import { serve } from "inngest/hono";
import { inngest } from "./inngest/client.js";
import { functions } from "./inngest/functions.js";
import { store } from "./store/index.js";

// The same app runs on Node (src/node.ts) and on Cloudflare Workers (src/worker.ts).
export const app = new Hono();

// Allow browser frontends (such as a v0 dashboard) to call this API.
app.use("/*", cors());

// Inngest calls this endpoint to run each step.
app.on(["GET", "PUT", "POST"], "/api/inngest", serve({ client: inngest, functions }));

app.get("/", (c) =>
  c.json({
    service: "fuel-delivery-demo",
    routes: [
      "POST /orders {customerId, litres, site?}",
      "POST /orders/:id/accept",
      "POST /orders/:id/deliver {dispensedLitres}",
      "POST /orders/:id/cancel",
      "GET /orders/:id",
      "GET /orders",
      "GET /drivers",
    ],
  }),
);

// The API only records the order and emits an event, then replies at once.
// Everything slow happens in the workflow.
app.post("/orders", async (c) => {
  const body = await c.req.json<{ customerId?: string; litres?: number; site?: string }>();
  const litres = Number(body.litres);
  if (!body.customerId || !Number.isFinite(litres) || litres <= 0) {
    return c.json({ error: "customerId and a positive litres are required" }, 400);
  }
  const id = `ord-${crypto.randomUUID().slice(0, 8)}`;
  const site = body.site ?? "Site A";
  await store().createOrder({ id, customerId: body.customerId, litres, site, status: "placed" });
  await store().log(id, `placed by ${body.customerId} for ${litres} L at ${site}`);
  await inngest.send({
    name: "order/placed",
    data: { orderId: id, customerId: body.customerId, litres },
  });
  return c.json({ orderId: id, status: "placed" }, 202);
});

// Driver app: accept the offered job.
app.post("/orders/:id/accept", async (c) => {
  const order = await store().getOrder(c.req.param("id"));
  if (!order?.driverId) return c.json({ error: "no driver offered yet" }, 404);
  await inngest.send({
    name: "driver/accepted",
    data: { orderId: order.id, driverId: order.driverId },
  });
  return c.json({ ok: true, driverId: order.driverId });
});

// Bowser flow meter: report litres dispensed.
app.post("/orders/:id/deliver", async (c) => {
  const order = await store().getOrder(c.req.param("id"));
  if (!order) return c.json({ error: "unknown order" }, 404);
  const { dispensedLitres } = await c.req.json<{ dispensedLitres?: number }>();
  const dispensed = Number(dispensedLitres);
  if (!Number.isFinite(dispensed) || dispensed < 0) {
    return c.json({ error: "dispensedLitres is required" }, 400);
  }
  await inngest.send({
    name: "delivery/completed",
    data: { orderId: order.id, dispensedLitres: dispensed },
  });
  return c.json({ ok: true });
});

app.post("/orders/:id/cancel", async (c) => {
  const order = await store().getOrder(c.req.param("id"));
  if (!order) return c.json({ error: "unknown order" }, 404);
  if (order.driverId) await store().releaseDriver(order.driverId);
  await store().updateOrder(order.id, { status: "cancelled" });
  await store().log(order.id, "cancelled by customer");
  await inngest.send({ name: "order/cancelled", data: { orderId: order.id } });
  return c.json({ ok: true });
});

app.get("/orders/:id", async (c) => {
  const order = await store().getOrder(c.req.param("id"));
  return order ? c.json(order) : c.json({ error: "unknown order" }, 404);
});

app.get("/orders", async (c) => c.json(await store().listOrders()));

app.get("/drivers", async (c) => c.json(await store().listDrivers()));
