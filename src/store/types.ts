// Storage interface with two implementations:
//   memory.ts  for the local Node run (no database needed)
//   d1.ts      for Cloudflare Workers (D1 database)
// The workflow's own progress is never stored here: Inngest holds that.

export type OrderStatus =
  | "placed"
  | "credit_rejected"
  | "awaiting_driver"
  | "out_for_delivery"
  | "delivered"
  | "invoiced"
  | "no_driver_available"
  | "delivery_overdue"
  | "cancelled";

export interface TimelineEntry {
  at: string;
  note: string;
}

export interface Order {
  id: string;
  customerId: string;
  litres: number;
  site: string;
  status: OrderStatus;
  driverId?: string;
  dispensedLitres?: number;
  invoiceId?: string;
  timeline: TimelineEntry[];
}

export interface Driver {
  id: string;
  name: string;
  bowser: string;
  busy: boolean;
}

export type OrderPatch = Partial<
  Pick<Order, "status" | "driverId" | "dispensedLitres" | "invoiceId">
>;

export interface Store {
  createOrder(order: Omit<Order, "timeline">): Promise<void>;
  getOrder(id: string): Promise<Order | null>;
  listOrders(): Promise<Omit<Order, "timeline">[]>;
  updateOrder(id: string, patch: OrderPatch): Promise<void>;
  log(orderId: string, note: string): Promise<void>;
  /** Marks a free driver busy and returns them, or null if none is free. */
  claimDriver(exclude: string[]): Promise<Driver | null>;
  releaseDriver(id: string): Promise<void>;
  listDrivers(): Promise<Driver[]>;
  /** Adds one to the order's ERP call counter and returns the new value. */
  countErpAttempt(orderId: string): Promise<number>;
}

export const SEED_DRIVERS: Driver[] = [
  { id: "drv-1", name: "Ramesh", bowser: "HR-55-A-1001", busy: false },
  { id: "drv-2", name: "Suresh", bowser: "HR-55-A-1002", busy: false },
  { id: "drv-3", name: "Imran", bowser: "HR-55-A-1003", busy: false },
];

// Customers with a credit limit in litres. "cust-blocked" always fails credit.
export const CREDIT_LIMIT_LITRES: Record<string, number> = {
  "cust-acme": 5000,
  "cust-metro": 20000,
  "cust-blocked": 0,
};

export const clock = () => new Date().toISOString().slice(11, 19);
