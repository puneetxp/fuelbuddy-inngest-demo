// Cloudflare Workers entrypoint: D1 storage and Inngest Cloud.
import { env } from "cloudflare:workers";
import { app } from "./app.js";
import { setStore } from "./store/index.js";
import { D1Store } from "./store/d1.js";

setStore(new D1Store(env.DB));

export default app;
