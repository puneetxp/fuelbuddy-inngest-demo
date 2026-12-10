// Fake external systems. Each function is called from inside a step.run(),
// so Inngest retries it on failure and never repeats it once it has succeeded.

import { creditLimitLitres, drivers, log, orders, setStatus } from "./db.js";

export function checkCredit(customerId: string, litres: number) {
  const limit = creditLimitLitres[customerId] ?? 0;
  return { approved: litres <= limit, limit };
}

export function assignDriver(orderId: string, exclude: string[]) {
  const driver = drivers.find((d) => !d.busy && !exclude.includes(d.id));
  if (!driver) return null;
  driver.busy = true;
  const order = orders.get(orderId);
  if (order) order.driverId = driver.id;
  setStatus(orderId, "awaiting_driver");
  log(orderId, `offered to ${driver.name} (${driver.id}, bowser ${driver.bowser})`);
  return { id: driver.id, name: driver.name, bowser: driver.bowser };
}

export function releaseDriver(driverId: string) {
  const driver = drivers.find((d) => d.id === driverId);
  if (driver) driver.busy = false;
}

// The ERP is "down" for the first call per order, to show a step retrying.
const erpAttempts = new Map<string, number>();

export function createErpInvoice(orderId: string, litres: number) {
  const attempt = (erpAttempts.get(orderId) ?? 0) + 1;
  erpAttempts.set(orderId, attempt);
  if (attempt === 1) {
    log(orderId, "ERP invoice call failed (attempt 1): 503 from ERP");
    throw new Error("ERP unavailable (503)");
  }
  const invoiceId = `INV-${orderId.toUpperCase()}`;
  const order = orders.get(orderId);
  if (order) order.invoiceId = invoiceId;
  setStatus(orderId, "invoiced");
  log(orderId, `ERP invoice ${invoiceId} created for ${litres} L (attempt ${attempt})`);
  return { invoiceId, litres, amount: litres * 90 };
}

export function notify(orderId: string, message: string) {
  log(orderId, `SMS to customer: ${message}`);
  return { sent: true };
}
