-- Which emails each person wants (2026-12-01). No row = everything. Additive, safe twice.
--   all        every update by email
--   important  only what needs them (money, signatures, tickets, their bids and jobs); not chat or new-job alerts
--   none       nothing by email except password links; updates still show in the app
CREATE TABLE IF NOT EXISTS email_prefs (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  level TEXT NOT NULL DEFAULT 'all' CHECK (level IN ('all','important','none')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
