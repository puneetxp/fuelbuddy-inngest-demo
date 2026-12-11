// Local entrypoint: Node.js and the Inngest dev server.
// Uses PostgreSQL when DATABASE_URL is set, otherwise in-memory storage.
import { serve } from "@hono/node-server";
import { app } from "./app.js";
import { setStore } from "./store/index.js";
import { MemoryStore } from "./store/memory.js";
import { databaseUrl, PostgresStore } from "./store/postgres.js";

const url = databaseUrl();
setStore(url ? new PostgresStore(url) : new MemoryStore());

const port = Number(process.env.PORT ?? 3000);
serve({ fetch: app.fetch, port }, () => {
  console.log(`Fuel delivery API on http://localhost:${port} (${url ? "PostgreSQL" : "memory"} store)`);
});
