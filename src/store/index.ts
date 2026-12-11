import type { Store } from "./types.js";

let current: Store | undefined;

/** Each entrypoint (Node or Worker) installs its own store at startup. */
export function setStore(store: Store) {
  current = store;
}

export function store(): Store {
  if (!current) throw new Error("store not initialised");
  return current;
}

export * from "./types.js";
