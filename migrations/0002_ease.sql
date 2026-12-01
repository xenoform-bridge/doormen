-- Easier to use (2026-12-01): updates, password resets, questions before bidding, reminders. Additive, safe twice.
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  job_id INTEGER,
  text TEXT NOT NULL,
  link TEXT,
  read_at TEXT,
  emailed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS notifications_user ON notifications (user_id, read_at, id);

CREATE TABLE IF NOT EXISTS password_resets (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Questions bidders ask before bidding. Every bidder sees the questions and answers, never who asked.
CREATE TABLE IF NOT EXISTS job_questions (
  id INTEGER PRIMARY KEY,
  job_id INTEGER NOT NULL REFERENCES jobs(id),
  contractor_id INTEGER NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  answer TEXT,
  answered_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Reminders sent for a stage waiting on the customer (0, 1 or 2), so the daily run sends each once
CREATE TABLE IF NOT EXISTS stage_reminders (
  milestone_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  sent_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (milestone_id, kind)
);
