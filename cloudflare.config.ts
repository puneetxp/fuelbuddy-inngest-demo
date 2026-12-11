import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/worker.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "fuel-delivery-demo",
    entrypoint,
    compatibilityDate: "2026-12-01",
    // Lets the Inngest SDK read its keys from process.env.
    compatibilityFlags: ["nodejs_compat"],
    env: {
      DB: bindings.d1({ name: "fuel-delivery-demo" }),
      // Longer than the local demo so a person has time to respond by hand.
      DRIVER_ACCEPT_TIMEOUT: bindings.text("2m"),
      DELIVERY_TIMEOUT: bindings.text("15m"),
      // Set separately as secrets, from the Inngest Cloud dashboard:
      //   INNGEST_EVENT_KEY, INNGEST_SIGNING_KEY
    },
  },
});
