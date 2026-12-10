import Fastify from "fastify";
import inngestFastify from "inngest/fastify";
import { inngest } from "./inngest/client.js";
import { functions } from "./inngest/functions.js";
import { drivers, log, orders, setStatus, type Order } from "./db.js";

const app = Fastify();

// Inngest calls this endpoint (/api/inngest) to run each step.
app.register(inngestFastify, { client: inngest, functions });

let nextId = 1;

// The API only records the order and emits an event, then replies at once.
// Everything slow happens in the workflow.
app.post<{ Body: { customerId: string; litres: number; site?: string } }>(
  "/orders",
  async (req, reply) => {
    const { customerId, litres, site = "Site A" } = req.body;
    const id = `ord-${nextId++}`;
    const order: Order = { id, customerId, litres, site, status: "placed", timeline: [] };
    orders.set(id, order);
    log(id, `placed by ${customerId} for ${litres} L at ${site}`);
    await inngest.send({ name: "order/placed", data: { orderId: id, customerId, litres } });
    return reply.code(202).send({ orderId: id, status: order.status });
  },
);

// Driver app: accept the offered job.
app.post<{ Params: { id: string } }>("/orders/:id/accept", async (req, reply) => {
  const order = orders.get(req.params.id);
  if (!order?.driverId) return reply.code(404).send({ error: "no driver offered yet" });
  await inngest.send({
    name: "driver/accepted",
    data: { orderId: order.id, driverId: order.driverId },
  });
  return { ok: true, driverId: order.driverId };
});

// Bowser flow meter: report litres dispensed.
app.post<{ Params: { id: string }; Body: { dispensedLitres: number } }>(
  "/orders/:id/deliver",
  async (req, reply) => {
    const order = orders.get(req.params.id);
    if (!order) return reply.code(404).send({ error: "unknown order" });
    await inngest.send({
      name: "delivery/completed",
      data: { orderId: order.id, dispensedLitres: req.body.dispensedLitres },
    });
    return { ok: true };
  },
);

app.post<{ Params: { id: string } }>("/orders/:id/cancel", async (req, reply) => {
  const order = orders.get(req.params.id);
  if (!order) return reply.code(404).send({ error: "unknown order" });
  const driver = drivers.find((d) => d.id === order.driverId);
  if (driver) driver.busy = false;
  setStatus(order.id, "cancelled");
  log(order.id, "cancelled by customer");
  await inngest.send({ name: "order/cancelled", data: { orderId: order.id } });
  return { ok: true };
});

app.get<{ Params: { id: string } }>("/orders/:id", async (req, reply) => {
  const order = orders.get(req.params.id);
  return order ?? reply.code(404).send({ error: "unknown order" });
});

app.get("/orders", async () =>
  [...orders.values()].map(({ id, customerId, litres, status }) => ({ id, customerId, litres, status })),
);

app.get("/drivers", async () => drivers);

const port = Number(process.env.PORT ?? 3000);
app.listen({ port, host: "0.0.0.0" }).then(() => {
  console.log(`Fuel delivery API on http://localhost:${port}`);
});
