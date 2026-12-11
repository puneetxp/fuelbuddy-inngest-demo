// Creates the PostgreSQL tables and seed drivers. Safe to run more than once.
//   npm run db:migrate          (reads DATABASE_URL from .env or the environment)
import { readFileSync } from "node:fs";
import postgres from "postgres";
import { databaseUrl } from "../src/store/postgres.js";

const url = databaseUrl();
if (!url) {
  console.error("Set DATABASE_URL to a PostgreSQL connection string first.");
  process.exit(1);
}

const sql = postgres(url, { prepare: false, max: 1, onnotice: () => {} });
const file = new URL("../db/postgres/0001_init.sql", import.meta.url);
await sql.unsafe(readFileSync(file, "utf8"));
const drivers = await sql`SELECT count(*)::int AS n FROM drivers`;
console.log(`Tables ready. Drivers: ${drivers[0].n}`);
await sql.end();
