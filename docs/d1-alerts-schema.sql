-- Schema for the Cloudflare D1 store behind /api/alerts.
-- Applied to predict-natural-disasters-alerts (b9716d86-78a7-49aa-853e-54593a9fa29c).

CREATE TABLE IF NOT EXISTS kv (
  k   TEXT PRIMARY KEY,
  v   TEXT,
  exp INTEGER
);

CREATE TABLE IF NOT EXISTS sets (
  k TEXT NOT NULL,
  m TEXT NOT NULL,
  PRIMARY KEY (k, m)
);

CREATE INDEX IF NOT EXISTS sets_k ON sets (k);
CREATE INDEX IF NOT EXISTS kv_exp ON kv (exp);
