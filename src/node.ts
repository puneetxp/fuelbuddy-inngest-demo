// Local entrypoint: Node.js with in-memory storage and the Inngest dev server.
import { serve } from "@hono/node-server";
import { app } from "./app.js";
import { setStore } from "./store/index.js";
import { MemoryStore } from "./store/memory.js";

setStore(new MemoryStore());

const port = Number(process.env.PORT ?? 3000);
serve({ fetch: app.fetch, port }, () => {
  console.log(`Fuel delivery API on http://localhost:${port}`);
});
