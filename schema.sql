-- Weather Watcher D1 schema
CREATE TABLE IF NOT EXISTS devices (
  id          TEXT PRIMARY KEY,           -- sha256(device token); the raw token never leaves the device + request
  endpoint    TEXT,                       -- Web Push subscription endpoint (NULL = notifications off)
  p256dh      TEXT,
  auth        TEXT,
  prefs       TEXT NOT NULL DEFAULT '{}', -- JSON: categories, freeze threshold, units, quiet hours
  home        TEXT,                       -- JSON location {lat,lon,name,cc,us,tz}
  current     TEXT,                       -- JSON location of last known device position
  current_at  INTEGER,
  track       INTEGER NOT NULL DEFAULT 0, -- 1 = also alert for current location
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS devices_endpoint ON devices(endpoint);

-- One row per (device, alert) already delivered, so nothing is ever sent twice.
CREATE TABLE IF NOT EXISTS sent (
  device_id TEXT NOT NULL,
  key       TEXT NOT NULL,
  sent_at   INTEGER NOT NULL,
  PRIMARY KEY (device_id, key)
);
CREATE INDEX IF NOT EXISTS sent_at_idx ON sent(sent_at);

-- Small TTL cache (the Workers Cache API is a no-op on workers.dev, so we use D1).
CREATE TABLE IF NOT EXISTS cache (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
