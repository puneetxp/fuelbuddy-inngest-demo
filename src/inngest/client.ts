import { Inngest } from "inngest";

// One client per app. In dev (INNGEST_DEV=1) it talks to the local dev server
// on http://localhost:8288; in production it talks to Inngest Cloud.
export const inngest = new Inngest({ id: "fuel-delivery-demo" });
