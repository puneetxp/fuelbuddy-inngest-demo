import postgres from "postgres";
import { clock, type Driver, type Order, type OrderPatch, type Store } from "./types.js";

interface OrderRow {
  id: string;
  customer_id: string;
  litres: number;
  site: string;
  status: Order["status"];
  driver_id: string | null;
  dispensed_litres: number | null;
  invoice_id: string | null;
}

const toOrder = (r: OrderRow): Omit<Order, "timeline"> => ({
  id: r.id,
  customerId: r.customer_id,
  litres: r.litres,
  site: r.site,
  status: r.status,
  driverId: r.driver_id ?? undefined,
  dispensedLitres: r.dispensed_litres ?? undefined,
  invoiceId: r.invoice_id ?? undefined,
});

/** The connection string, under any of the names Vercel's Neon and Supabase integrations use. */
export function databaseUrl(): string | undefined {
  return (
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.SUPABASE_DB_URL ||
    undefined
  );
}

/** Works with Neon, Supabase or any PostgreSQL, through one connection string. */
export class PostgresStore implements Store {
  private sql: postgres.Sql;

  constructor(url: string) {
    this.sql = postgres(url, {
      // Pooled connections (Supabase pooler, Neon pooler) do not support prepared statements.
      prepare: false,
      // Serverless functions are short-lived; keep the pool small.
      max: 3,
      idle_timeout: 20,
      onnotice: () => {},
    });
  }

  async createOrder(o: Omit<Order, "timeline">) {
    await this.sql`
      INSERT INTO orders (id, customer_id, litres, site, status)
      VALUES (${o.id}, ${o.customerId}, ${o.litres}, ${o.site}, ${o.status})`;
  }

  async getOrder(id: string) {
    const rows = await this.sql<OrderRow[]>`SELECT * FROM orders WHERE id = ${id}`;
    if (rows.length === 0) return null;
    const timeline = await this.sql<{ at: string; note: string }[]>`
      SELECT at, note FROM timeline WHERE order_id = ${id} ORDER BY id`;
    return { ...toOrder(rows[0]), timeline: timeline.map((t) => ({ at: t.at, note: t.note })) };
  }

  async listOrders() {
    const rows = await this.sql<OrderRow[]>`
      SELECT * FROM orders ORDER BY created_at DESC LIMIT 50`;
    return rows.map(toOrder);
  }

  async updateOrder(id: string, patch: OrderPatch) {
    const row: Record<string, string | number | null> = {};
    if ("status" in patch) row.status = patch.status ?? null;
    if ("driverId" in patch) row.driver_id = patch.driverId ?? null;
    if ("dispensedLitres" in patch) row.dispensed_litres = patch.dispensedLitres ?? null;
    if ("invoiceId" in patch) row.invoice_id = patch.invoiceId ?? null;
    if (Object.keys(row).length === 0) return;
    await this.sql`UPDATE orders SET ${this.sql(row)} WHERE id = ${id}`;
  }

  async log(orderId: string, note: string) {
    const at = clock();
    await this.sql`INSERT INTO timeline (order_id, at, note) VALUES (${orderId}, ${at}, ${note})`;
    console.log(`[${at}] ${orderId}: ${note}`);
  }

  async claimDriver(exclude: string[]) {
    // One statement with a row lock, so two orders cannot claim the same driver.
    const rows = await this.sql<{ id: string; name: string; bowser: string }[]>`
      UPDATE drivers SET busy = TRUE
      WHERE id = (
        SELECT id FROM drivers
        WHERE busy = FALSE AND NOT (id = ANY(${exclude}::text[]))
        ORDER BY id
        LIMIT 1
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id, name, bowser`;
    return rows.length ? { ...rows[0], busy: true } : null;
  }

  async releaseDriver(id: string) {
    await this.sql`UPDATE drivers SET busy = FALSE WHERE id = ${id}`;
  }

  async listDrivers(): Promise<Driver[]> {
    const rows = await this.sql<Driver[]>`SELECT id, name, bowser, busy FROM drivers ORDER BY id`;
    return rows.map((r) => ({ id: r.id, name: r.name, bowser: r.bowser, busy: r.busy }));
  }

  async countErpAttempt(orderId: string) {
    const rows = await this.sql<{ erp_attempts: number }[]>`
      UPDATE orders SET erp_attempts = erp_attempts + 1
      WHERE id = ${orderId}
      RETURNING erp_attempts`;
    return rows[0]?.erp_attempts ?? 1;
  }

  async close() {
    await this.sql.end();
  }
}
