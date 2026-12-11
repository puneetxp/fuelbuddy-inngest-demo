// Vercel entrypoint: PostgreSQL (Neon or Supabase) and Inngest Cloud.
// vercel.json sends every request here.
import { app } from "../src/app.js";
import { setStore } from "../src/store/index.js";
import { databaseUrl, PostgresStore } from "../src/store/postgres.js";

const url = databaseUrl();
if (!url) throw new Error("Set DATABASE_URL (or POSTGRES_URL) to a PostgreSQL connection string");
setStore(new PostgresStore(url));

// Vercel passes a standard Request and expects a standard Response.
const handler = (request: Request) => app.fetch(request);
export const GET = handler;
export const POST = handler;
export const PUT = handler;
