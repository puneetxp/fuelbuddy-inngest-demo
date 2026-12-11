-- PostgreSQL tables (Neon, Supabase or any Postgres). Safe to run more than once.

CREATE TABLE IF NOT EXISTS drivers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  bowser TEXT NOT NULL,
  busy BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL,
  litres DOUBLE PRECISION NOT NULL,
  site TEXT NOT NULL,
  status TEXT NOT NULL,
  driver_id TEXT REFERENCES drivers(id),
  dispensed_litres DOUBLE PRECISION,
  invoice_id TEXT,
  erp_attempts INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS timeline (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  at TEXT NOT NULL,
  note TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS timeline_order ON timeline(order_id);

INSERT INTO drivers (id, name, bowser) VALUES
  ('drv-1', 'Ramesh', 'HR-55-A-1001'),
  ('drv-2', 'Suresh', 'HR-55-A-1002'),
  ('drv-3', 'Imran', 'HR-55-A-1003')
ON CONFLICT (id) DO NOTHING;
