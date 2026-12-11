// Vercel entrypoint: PostgreSQL (Neon or Supabase) and Inngest Cloud.
// vercel.json sends every request here.
import { app } from "../src/app.js";
import { setStore } from "../src/store/index.js";
import { databaseUrl, PostgresStore } from "../src/store/postgres.js";

let initialized = false;
function ensureStore() {
  if (initialized) return;
  const url = databaseUrl();
  if (!url) throw new Error("Set DATABASE_URL (or POSTGRES_URL) to a PostgreSQL connection string");
  setStore(new PostgresStore(url));
  initialized = true;
}

// Vercel passes a standard Request and expects a standard Response.
const handler = (request: Request) => {
  if (request.method !== "OPTIONS") ensureStore();
  return app.fetch(request);
};
export const GET = handler;
export const POST = handler;
export const PUT = handler;
export const OPTIONS = handler;
