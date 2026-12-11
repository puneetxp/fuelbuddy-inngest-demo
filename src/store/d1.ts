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

const COLUMNS: Record<keyof OrderPatch, string> = {
  status: "status",
  driverId: "driver_id",
  dispensedLitres: "dispensed_litres",
  invoiceId: "invoice_id",
};

export class D1Store implements Store {
  constructor(private db: D1Database) {}

  async createOrder(o: Omit<Order, "timeline">) {
    await this.db
      .prepare("INSERT INTO orders (id, customer_id, litres, site, status) VALUES (?, ?, ?, ?, ?)")
      .bind(o.id, o.customerId, o.litres, o.site, o.status)
      .run();
  }

  async getOrder(id: string) {
    const row = await this.db.prepare("SELECT * FROM orders WHERE id = ?").bind(id).first<OrderRow>();
    if (!row) return null;
    const timeline = await this.db
      .prepare("SELECT at, note FROM timeline WHERE order_id = ? ORDER BY id")
      .bind(id)
      .all<{ at: string; note: string }>();
    return { ...toOrder(row), timeline: timeline.results };
  }

  async listOrders() {
    const rows = await this.db
      .prepare("SELECT * FROM orders ORDER BY created_at DESC LIMIT 50")
      .all<OrderRow>();
    return rows.results.map(toOrder);
  }

  async updateOrder(id: string, patch: OrderPatch) {
    const keys = Object.keys(patch) as (keyof OrderPatch)[];
    if (keys.length === 0) return;
    const sets = keys.map((k) => `${COLUMNS[k]} = ?`).join(", ");
    await this.db
      .prepare(`UPDATE orders SET ${sets} WHERE id = ?`)
      .bind(...keys.map((k) => patch[k] ?? null), id)
      .run();
  }

  async log(orderId: string, note: string) {
    const at = clock();
    await this.db
      .prepare("INSERT INTO timeline (order_id, at, note) VALUES (?, ?, ?)")
      .bind(orderId, at, note)
      .run();
    console.log(`[${at}] ${orderId}: ${note}`);
  }

  async claimDriver(exclude: string[]) {
    // One statement, so two orders cannot claim the same driver.
    const marks = exclude.map(() => "?").join(", ");
    const notIn = exclude.length ? `AND id NOT IN (${marks})` : "";
    const row = await this.db
      .prepare(
        `UPDATE drivers SET busy = 1
         WHERE id = (SELECT id FROM drivers WHERE busy = 0 ${notIn} ORDER BY id LIMIT 1)
         RETURNING id, name, bowser`,
      )
      .bind(...exclude)
      .first<{ id: string; name: string; bowser: string }>();
    return row ? { ...row, busy: true } : null;
  }

  async releaseDriver(id: string) {
    await this.db.prepare("UPDATE drivers SET busy = 0 WHERE id = ?").bind(id).run();
  }

  async listDrivers(): Promise<Driver[]> {
    const rows = await this.db
      .prepare("SELECT id, name, bowser, busy FROM drivers ORDER BY id")
      .all<{ id: string; name: string; bowser: string; busy: number }>();
    return rows.results.map((r) => ({ ...r, busy: r.busy === 1 }));
  }

  async countErpAttempt(orderId: string) {
    const row = await this.db
      .prepare("UPDATE orders SET erp_attempts = erp_attempts + 1 WHERE id = ? RETURNING erp_attempts")
      .bind(orderId)
      .first<{ erp_attempts: number }>();
    return row?.erp_attempts ?? 1;
  }
}
