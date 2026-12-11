CREATE TABLE orders (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL,
  litres REAL NOT NULL,
  site TEXT NOT NULL,
  status TEXT NOT NULL,
  driver_id TEXT,
  dispensed_litres REAL,
  invoice_id TEXT,
  erp_attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE timeline (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id TEXT NOT NULL REFERENCES orders(id),
  at TEXT NOT NULL,
  note TEXT NOT NULL
);

CREATE INDEX timeline_order ON timeline(order_id);

CREATE TABLE drivers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  bowser TEXT NOT NULL,
  busy INTEGER NOT NULL DEFAULT 0
);

INSERT INTO drivers (id, name, bowser) VALUES
  ('drv-1', 'Ramesh', 'HR-55-A-1001'),
  ('drv-2', 'Suresh', 'HR-55-A-1002'),
  ('drv-3', 'Imran', 'HR-55-A-1003');
