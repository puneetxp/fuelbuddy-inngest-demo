import { clock, SEED_DRIVERS, type Driver, type Order, type OrderPatch, type Store } from "./types.js";

export class MemoryStore implements Store {
  private orders = new Map<string, Order>();
  private drivers: Driver[] = SEED_DRIVERS.map((d) => ({ ...d }));
  private erpAttempts = new Map<string, number>();

  async createOrder(order: Omit<Order, "timeline">) {
    this.orders.set(order.id, { ...order, timeline: [] });
  }

  async getOrder(id: string) {
    return this.orders.get(id) ?? null;
  }

  async listOrders() {
    return [...this.orders.values()].map(({ timeline: _timeline, ...rest }) => rest);
  }

  async updateOrder(id: string, patch: OrderPatch) {
    const order = this.orders.get(id);
    if (order) Object.assign(order, patch);
  }

  async log(orderId: string, note: string) {
    const at = clock();
    this.orders.get(orderId)?.timeline.push({ at, note });
    console.log(`[${at}] ${orderId}: ${note}`);
  }

  async claimDriver(exclude: string[]) {
    const driver = this.drivers.find((d) => !d.busy && !exclude.includes(d.id));
    if (!driver) return null;
    driver.busy = true;
    return { ...driver };
  }

  async releaseDriver(id: string) {
    const driver = this.drivers.find((d) => d.id === id);
    if (driver) driver.busy = false;
  }

  async listDrivers() {
    return this.drivers.map((d) => ({ ...d }));
  }

  async countErpAttempt(orderId: string) {
    const attempt = (this.erpAttempts.get(orderId) ?? 0) + 1;
    this.erpAttempts.set(orderId, attempt);
    return attempt;
  }
}
