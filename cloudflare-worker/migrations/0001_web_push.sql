CREATE TABLE IF NOT EXISTS reminder_schedule_versions (
  uid TEXT PRIMARY KEY,
  digest TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS reminders (
  uid TEXT NOT NULL,
  reminder_id TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  time TEXT NOT NULL,
  repeat TEXT NOT NULL CHECK (repeat IN ('once', 'daily', 'weekly')),
  date TEXT,
  days_json TEXT NOT NULL DEFAULT '[]',
  time_zone TEXT NOT NULL DEFAULT 'Europe/Warsaw',
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  next_at INTEGER,
  next_key TEXT,
  claim_until INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (uid, reminder_id)
);
CREATE INDEX IF NOT EXISTS reminders_due_idx ON reminders (enabled, next_at, claim_until);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint_hash TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS push_subscriptions_uid_idx ON push_subscriptions (uid);

CREATE TABLE IF NOT EXISTS push_deliveries (
  uid TEXT NOT NULL,
  reminder_id TEXT NOT NULL,
  occurrence_key TEXT NOT NULL,
  endpoint_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('sending', 'sent', 'retry', 'gone')),
  lease_until INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (uid, reminder_id, occurrence_key, endpoint_hash)
);
CREATE INDEX IF NOT EXISTS push_deliveries_updated_idx ON push_deliveries (updated_at);
