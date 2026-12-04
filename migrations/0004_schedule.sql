-- Scheduled stages: each stage has a fund-by date and a done-by date, agreed by both sides before signing.
-- Additive only, safe to run twice.

-- Days the contractor plans for each stage of a bid
CREATE TABLE IF NOT EXISTS bid_stage_days (
  bid_id INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  days INTEGER NOT NULL,
  PRIMARY KEY (bid_id, seq)
);

-- The agreed dates for each stage of a job
CREATE TABLE IF NOT EXISTS stage_schedule (
  milestone_id INTEGER PRIMARY KEY,
  fund_by TEXT NOT NULL,   -- YYYY-MM-DD, Edmonton
  due_on TEXT NOT NULL     -- YYYY-MM-DD, Edmonton
);

-- A change to the stages and dates that one side proposes and the other accepts, before signing
CREATE TABLE IF NOT EXISTS schedule_proposals (
  id INTEGER PRIMARY KEY,
  job_id INTEGER NOT NULL,
  proposed_by TEXT NOT NULL CHECK (proposed_by IN ('customer','contractor')),
  user_id INTEGER NOT NULL,
  body TEXT NOT NULL,      -- JSON list of {title, amount_cents, fund_by, due_on}
  note TEXT,
  status TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','accepted','declined','replaced')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  decided_at TEXT
);
CREATE INDEX IF NOT EXISTS schedule_proposals_job ON schedule_proposals (job_id, status);
