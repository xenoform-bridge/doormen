-- Invited bids: a job The Door Men sends straight to trades it already knows, each with a private link. No account needed to bid.
-- Additive and safe to run twice. (0004 is taken by the schedule work in pull request 2.)
-- platform_job_id and contractor_id are empty for now: they are where a job or a trade joins the full platform later.
CREATE TABLE IF NOT EXISTS invite_jobs (
  id INTEGER PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES users(id),
  address TEXT NOT NULL,                    -- the trades invited to this job see it
  place TEXT,                               -- which unit, which door
  buy TEXT NOT NULL DEFAULT 'us' CHECK (buy IN ('us','them')),   -- who buys the materials
  items TEXT NOT NULL,                      -- JSON [{t, d, photo}], photo = files.id
  mats TEXT NOT NULL DEFAULT '[]',          -- JSON [{q, n, p, about}]
  note TEXT,                                -- private: budget, rates. Never sent to a trade
  rev INTEGER NOT NULL DEFAULT 1,           -- goes up when the work or the materials change
  platform_job_id INTEGER REFERENCES jobs(id),
  created_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE TABLE IF NOT EXISTS invite_trades (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  contact TEXT,                             -- phone or email, only the desk sees it
  contractor_id INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL,
  deleted_at TEXT
);
-- Every signature ever given, never changed: what was signed is kept with it, word for word
CREATE TABLE IF NOT EXISTS invite_signatures (
  id INTEGER PRIMARY KEY,
  bid_id INTEGER NOT NULL,
  party TEXT NOT NULL CHECK (party IN ('trade','owner')),
  answers_id INTEGER,                       -- owner: the trade signature this approves
  name TEXT NOT NULL,
  strokes TEXT NOT NULL,                    -- JSON lines of the finger signature
  price_cents INTEGER,
  start_on TEXT,
  finish_on TEXT,
  job_rev INTEGER,
  paper TEXT,                               -- JSON of the job as it was signed
  paper_sha256 TEXT,
  user_id INTEGER,                          -- owner: who was signed in
  ip TEXT,
  user_agent TEXT,
  signed_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS invite_signatures_bid ON invite_signatures (bid_id, id);
CREATE TABLE IF NOT EXISTS invite_bids (
  id INTEGER PRIMARY KEY,
  job_id INTEGER NOT NULL REFERENCES invite_jobs(id),
  trade_id INTEGER NOT NULL REFERENCES invite_trades(id),
  name TEXT NOT NULL,
  sent_at TEXT, opened_at TEXT, told_at TEXT, passed_at TEXT,
  ask TEXT, ask_at TEXT,
  signature_id INTEGER REFERENCES invite_signatures(id),   -- the bid that counts now
  approval_id INTEGER REFERENCES invite_signatures(id),
  created_at TEXT NOT NULL,
  removed_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS invite_bids_once ON invite_bids (job_id, trade_id) WHERE removed_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS invite_bids_one_yes ON invite_bids (job_id) WHERE approval_id IS NOT NULL AND removed_at IS NULL;
-- The private links. Only a hash is kept, so the links can't be read out of the database.
CREATE TABLE IF NOT EXISTS invite_links (
  token_hash TEXT PRIMARY KEY,
  bid_id INTEGER NOT NULL REFERENCES invite_bids(id),
  created_at TEXT NOT NULL,
  ended_at TEXT
);
CREATE INDEX IF NOT EXISTS invite_links_bid ON invite_links (bid_id);
