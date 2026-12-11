// Fake external systems. Each function is called from inside a step.run(),
// so Inngest retries it on failure and never repeats it once it has succeeded.

import { CREDIT_LIMIT_LITRES, store } from "./store/index.js";

export function checkCredit(customerId: string, litres: number) {
  const limit = CREDIT_LIMIT_LITRES[customerId] ?? 0;
  return { approved: litres <= limit, limit };
}

export async function assignDriver(orderId: string, exclude: string[]) {
  const driver = await store().claimDriver(exclude);
  if (!driver) return null;
  await store().updateOrder(orderId, { driverId: driver.id, status: "awaiting_driver" });
  await store().log(orderId, `offered to ${driver.name} (${driver.id}, bowser ${driver.bowser})`);
  return { id: driver.id, name: driver.name, bowser: driver.bowser };
}

// The ERP is "down" for the first call per order, to show a step retrying.
export async function createErpInvoice(orderId: string, litres: number) {
  const attempt = await store().countErpAttempt(orderId);
  if (attempt === 1) {
    await store().log(orderId, "ERP invoice call failed (attempt 1): 503 from ERP");
    throw new Error("ERP unavailable (503)");
  }
  const invoiceId = `INV-${orderId.toUpperCase()}`;
  await store().updateOrder(orderId, { invoiceId, status: "invoiced" });
  await store().log(orderId, `ERP invoice ${invoiceId} created for ${litres} L (attempt ${attempt})`);
  return { invoiceId, litres, amount: litres * 90 };
}

export async function notify(orderId: string, message: string) {
  await store().log(orderId, `SMS to customer: ${message}`);
  return { sent: true };
}
