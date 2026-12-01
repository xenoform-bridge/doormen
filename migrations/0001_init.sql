-- The Door Men: bidding platform. Additive and safe to run twice.
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('customer','contractor','admin')),
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT,
  pw_hash TEXT NOT NULL,
  pw_salt TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  customer_kind TEXT,                       -- 'home' or 'business' (customers)
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY,
  user_id INTEGER,
  job_id INTEGER,
  action TEXT NOT NULL,
  detail TEXT,
  ip TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS audit_ip ON audit_log (ip, action, created_at);

-- Contractors: the business, the trades, and what backs up their credibility
CREATE TABLE IF NOT EXISTS contractors (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  business TEXT NOT NULL,
  trades TEXT NOT NULL DEFAULT '',          -- comma list
  areas TEXT NOT NULL DEFAULT '',
  about TEXT,
  years INTEGER,
  website TEXT,
  status TEXT NOT NULL DEFAULT 'applied' CHECK (status IN ('applied','approved','paused')),
  stripe_account TEXT,
  payouts_ready INTEGER NOT NULL DEFAULT 0,
  approved_at TEXT
);
CREATE TABLE IF NOT EXISTS contractor_docs (
  id INTEGER PRIMARY KEY,
  contractor_id INTEGER NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('id','insurance','wcb','licence','background','reference','trade_ticket')),
  detail TEXT,                              -- policy number, ticket number, reference name and phone
  expires_on TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','rejected')),
  file_id INTEGER,
  checked_by INTEGER,
  checked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Jobs: a customer's bid request
CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY,
  ref TEXT NOT NULL UNIQUE,
  customer_id INTEGER NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  trade TEXT NOT NULL,
  description TEXT NOT NULL,
  address TEXT,                             -- shown to the awarded contractor only
  area TEXT NOT NULL,                       -- neighbourhood or town, shown to bidders
  budget TEXT,
  timing TEXT,
  kind TEXT NOT NULL DEFAULT 'home' CHECK (kind IN ('home','business')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','awarded','active','complete','closed','cancelled')),
  bids_close_at TEXT,
  awarded_bid_id INTEGER,
  closed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS jobs_status ON jobs (status, trade);

-- Photos and files (D1 up to about 1.5 MB each; phones shrink photos before upload)
CREATE TABLE IF NOT EXISTS files (
  id INTEGER PRIMARY KEY,
  job_id INTEGER,
  user_id INTEGER NOT NULL,
  milestone_id INTEGER,
  ticket_id INTEGER,
  kind TEXT NOT NULL DEFAULT 'photo',       -- photo (before), progress, done, doc
  caption TEXT,
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  data TEXT NOT NULL,                       -- base64
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS files_job ON files (job_id);

-- Bids, broken into milestones
CREATE TABLE IF NOT EXISTS bids (
  id INTEGER PRIMARY KEY,
  job_id INTEGER NOT NULL REFERENCES jobs(id),
  contractor_id INTEGER NOT NULL REFERENCES users(id),
  total_cents INTEGER NOT NULL,
  start_on TEXT,
  days INTEGER,
  scope TEXT NOT NULL,                      -- what's included
  excludes TEXT,                            -- what's not
  warranty TEXT,
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','withdrawn','accepted','declined')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (job_id, contractor_id)
);
CREATE TABLE IF NOT EXISTS bid_milestones (
  bid_id INTEGER NOT NULL REFERENCES bids(id),
  seq INTEGER NOT NULL,
  title TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  PRIMARY KEY (bid_id, seq)
);

-- The agreement the platform writes, and each side's signature
CREATE TABLE IF NOT EXISTS agreements (
  id INTEGER PRIMARY KEY,
  job_id INTEGER NOT NULL REFERENCES jobs(id),
  version INTEGER NOT NULL DEFAULT 1,
  body TEXT NOT NULL,
  body_sha256 TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (job_id, version)
);
CREATE TABLE IF NOT EXISTS signatures (
  agreement_id INTEGER NOT NULL REFERENCES agreements(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  party TEXT NOT NULL CHECK (party IN ('customer','contractor')),
  typed_name TEXT NOT NULL,
  body_sha256 TEXT NOT NULL,
  ip TEXT,
  user_agent TEXT,
  signed_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (agreement_id, party)
);

-- Money held for each stage of the job
CREATE TABLE IF NOT EXISTS milestones (
  id INTEGER PRIMARY KEY,
  job_id INTEGER NOT NULL REFERENCES jobs(id),
  seq INTEGER NOT NULL,
  title TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  fee_cents INTEGER NOT NULL,               -- The Door Men's part, from src/fees.js
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','funding','funded','submitted','approved','released','disputed','refunded')),
  checkout_id TEXT,
  payment_intent TEXT,
  charge_id TEXT,
  transfer_id TEXT,
  change_ticket_id INTEGER,
  funded_at TEXT, submitted_at TEXT, approved_at TEXT, released_at TEXT,
  UNIQUE (job_id, seq)
);

-- Who to talk to on each job (the project directory)
CREATE TABLE IF NOT EXISTS job_contacts (
  id INTEGER PRIMARY KEY,
  job_id INTEGER NOT NULL REFERENCES jobs(id),
  role TEXT NOT NULL,                       -- Project manager, Plumber, Electrician, Permits, Engineer, Tile supplier...
  name TEXT NOT NULL,
  company TEXT,
  phone TEXT,
  email TEXT,
  added_by INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- The loop: everything said on a job. channel 'all' = customer, contractor and The Door Men;
-- 'customer' / 'contractor' = that side and The Door Men only.
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY,
  job_id INTEGER NOT NULL REFERENCES jobs(id),
  channel TEXT NOT NULL DEFAULT 'all' CHECK (channel IN ('all','customer','contractor')),
  user_id INTEGER NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS messages_job ON messages (job_id, channel, id);

-- Resolution tickets: scope changes, disagreements, delays. Claude drafts, the owner approves, both sides answer.
CREATE TABLE IF NOT EXISTS tickets (
  id INTEGER PRIMARY KEY,
  job_id INTEGER NOT NULL REFERENCES jobs(id),
  milestone_id INTEGER,
  opened_by INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('scope_change','disagreement','delay','quality','payment')),
  summary TEXT NOT NULL,
  ask TEXT,
  change_cents INTEGER,                     -- a scope change's price difference, + or -
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','drafted','sent','agreed','declined','withdrawn','closed')),
  draft TEXT,                               -- Claude's suggested resolution, editable by the owner
  draft_by TEXT,                            -- 'claude' or 'template'
  resolution TEXT,                          -- what was sent to both sides
  resolution_cents INTEGER,
  approved_by INTEGER,
  sent_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS ticket_answers (
  ticket_id INTEGER NOT NULL REFERENCES tickets(id),
  party TEXT NOT NULL CHECK (party IN ('customer','contractor')),
  answer TEXT NOT NULL CHECK (answer IN ('accept','decline')),
  note TEXT,
  user_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (ticket_id, party)
);

CREATE TABLE IF NOT EXISTS reviews (
  job_id INTEGER NOT NULL REFERENCES jobs(id),
  from_party TEXT NOT NULL CHECK (from_party IN ('customer','contractor')),
  from_user INTEGER NOT NULL,
  to_user INTEGER NOT NULL,
  stars INTEGER NOT NULL CHECK (stars BETWEEN 1 AND 5),
  on_time INTEGER,                          -- customer's view: finished when promised?
  body TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (job_id, from_party)
);

-- Payment events, so a Stripe webhook can be replayed safely
CREATE TABLE IF NOT EXISTS stripe_events (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
