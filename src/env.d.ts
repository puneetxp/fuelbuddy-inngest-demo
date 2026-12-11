// Binding types for the Worker entrypoint, written by hand because the
// generator (`cf workers types`) needs the Workers runtime, which does not
// run on every machine. Keep in step with cloudflare.config.ts.
declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    DRIVER_ACCEPT_TIMEOUT: string;
    DELIVERY_TIMEOUT: string;
  }
}
