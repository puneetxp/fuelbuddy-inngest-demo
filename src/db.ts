// In-memory stand-in for PostgreSQL so the demo needs no database.
// The workflow never reads its own progress from here: Inngest holds that.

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

export interface Order {
  id: string;
  customerId: string;
  litres: number;
  site: string;
  status: OrderStatus;
  driverId?: string;
  dispensedLitres?: number;
  invoiceId?: string;
  timeline: { at: string; note: string }[];
}

export interface Driver {
  id: string;
  name: string;
  bowser: string;
  busy: boolean;
}

export const orders = new Map<string, Order>();

export const drivers: Driver[] = [
  { id: "drv-1", name: "Ramesh", bowser: "HR-55-A-1001", busy: false },
  { id: "drv-2", name: "Suresh", bowser: "HR-55-A-1002", busy: false },
  { id: "drv-3", name: "Imran", bowser: "HR-55-A-1003", busy: false },
];

// Customers with a credit limit in litres. "cust-blocked" always fails credit.
export const creditLimitLitres: Record<string, number> = {
  "cust-acme": 5000,
  "cust-metro": 20000,
  "cust-blocked": 0,
};

export function log(orderId: string, note: string) {
  const order = orders.get(orderId);
  const at = new Date().toISOString().slice(11, 19);
  order?.timeline.push({ at, note });
  console.log(`[${at}] ${orderId}: ${note}`);
}

export function setStatus(orderId: string, status: OrderStatus) {
  const order = orders.get(orderId);
  if (order) order.status = status;
}
