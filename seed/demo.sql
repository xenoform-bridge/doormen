-- DEMO data, local only (never on the live database). Password for every account: Demo-pass-2026
INSERT OR IGNORE INTO users (id, role, name, email, phone, pw_hash, pw_salt, customer_kind) VALUES
 (1,'admin','Door Men Office','office@doormen.test','587-487-8518','ee8df491a66eb0f235794c1b8df8f1b21a14164f14700e39f3be1ec33ee8f967','doormen-demo-salt-0001',NULL),
 (2,'customer','Pat Homeowner','pat@example.test','780-555-0142','ee8df491a66eb0f235794c1b8df8f1b21a14164f14700e39f3be1ec33ee8f967','doormen-demo-salt-0001','home'),
 (3,'customer','Riverbend Dental (Sam Lee)','sam@example.test','780-555-0178','ee8df491a66eb0f235794c1b8df8f1b21a14164f14700e39f3be1ec33ee8f967','doormen-demo-salt-0001','business'),
 (10,'contractor','Dana Tiler','dana@example.test','780-555-0110','ee8df491a66eb0f235794c1b8df8f1b21a14164f14700e39f3be1ec33ee8f967','doormen-demo-salt-0001',NULL),
 (11,'contractor','Marco Builds','marco@example.test','780-555-0111','ee8df491a66eb0f235794c1b8df8f1b21a14164f14700e39f3be1ec33ee8f967','doormen-demo-salt-0001',NULL),
 (12,'contractor','Jess Volt','jess@example.test','780-555-0112','ee8df491a66eb0f235794c1b8df8f1b21a14164f14700e39f3be1ec33ee8f967','doormen-demo-salt-0001',NULL);
INSERT OR IGNORE INTO contractors (user_id, business, trades, areas, about, years, status, payouts_ready, stripe_account, approved_at) VALUES
 (10,'Northside Tile Co.','Flooring and tile,General renovation','Edmonton, St. Albert','Tile showers, floors and backsplashes. Crew of three. Schluter certified.',12,'approved',1,'acct_simulated_10',datetime('now','-90 days')),
 (11,'Marco Builds Ltd.','General renovation,Basement development,Carpentry and framing,Commercial fit-out','Edmonton, Sherwood Park','Basements, kitchens and small commercial fit-outs. Two crews, our own framers.',8,'approved',1,'acct_simulated_11',datetime('now','-60 days')),
 (12,'Volt Electric','Electrical','Edmonton','Master electrician, residential and light commercial.',5,'applied',0,NULL,NULL);
INSERT OR IGNORE INTO contractor_docs (id, contractor_id, kind, detail, expires_on, status, checked_by, checked_at) VALUES
 (1,10,'id','Alberta driver licence',NULL,'verified',1,datetime('now','-90 days')),
 (2,10,'insurance','Intact, $2M CGL, policy 88-1234','2027-08-31','verified',1,datetime('now','-90 days')),
 (3,10,'wcb','WCB clearance letter','2027-01-31','verified',1,datetime('now','-90 days')),
 (4,10,'licence','Edmonton business licence 123456','2027-03-31','verified',1,datetime('now','-90 days')),
 (5,10,'reference','Two homeowners, Terwillegar and Glenora',NULL,'verified',1,datetime('now','-90 days')),
 (6,11,'id','Alberta driver licence',NULL,'verified',1,datetime('now','-60 days')),
 (7,11,'insurance','Aviva, $5M CGL','2027-05-31','verified',1,datetime('now','-60 days')),
 (8,11,'wcb','WCB clearance letter','2027-01-31','verified',1,datetime('now','-60 days')),
 (9,11,'background','Police information check',NULL,'verified',1,datetime('now','-60 days')),
 (10,12,'id','Alberta driver licence',NULL,'pending',NULL,NULL),
 (11,12,'trade_ticket','Red Seal electrician 0042',NULL,'pending',NULL,NULL),
 (12,12,'insurance','Wawanesa $2M','2027-02-28','pending',NULL,NULL);

-- Job 1: open, two bids
INSERT OR IGNORE INTO jobs (id, ref, customer_id, title, trade, description, address, area, budget, timing, kind, status, bids_close_at, created_at) VALUES
 (1,'DM-7Q2KD',2,'Retile main bathroom shower','Flooring and tile','Old tub surround tile is cracked and the grout is mouldy behind the tap. Want it taken down to the studs, waterproofed, and tiled to the ceiling. We have picked 12x24 porcelain. Tub stays.','4412 Terwillegar Blvd NW','Terwillegar, Edmonton','$5,000 to $15,000','Within a month','home','open',datetime('now','+5 days'),datetime('now','-2 days'));
INSERT OR IGNORE INTO bids (id, job_id, contractor_id, total_cents, start_on, days, scope, excludes, warranty, created_at) VALUES
 (1,1,10,684000,'2026-12-14',5,'Demo surround to studs, replace damaged drywall with cement board, Schluter Kerdi waterproofing, tile to ceiling with your porcelain, new niche, epoxy grout, silicone and clean-up. Haul away debris.','Tile purchase, valve replacement','2 years on workmanship and waterproofing',datetime('now','-1 day')),
 (2,1,11,612000,'2027-01-05',6,'Remove tile and board, install new backer and liquid membrane, tile to ceiling, standard grout, clean-up.','Tile purchase, niche, plumbing','1 year on workmanship',datetime('now','-20 hours'));
INSERT OR IGNORE INTO bid_milestones (bid_id, seq, title, amount_cents) VALUES
 (1,1,'Demolition and waterproofing',228000),(1,2,'Tile to ceiling and niche',342000),(1,3,'Grout, silicone and walkthrough',114000),
 (2,1,'Demolition and backer board',204000),(2,2,'Tile and grout',408000);

-- Job 2: commercial, active, stage 1 paid, stage 2 funded, contacts, messages, a scope-change ticket drafted
INSERT OR IGNORE INTO jobs (id, ref, customer_id, title, trade, description, address, area, budget, timing, kind, status, bids_close_at, awarded_bid_id, created_at) VALUES
 (2,'DM-K8M3P',3,'Dental office reception fit-out','Commercial fit-out','New reception desk wall, two partition walls, LVP flooring in the waiting room, paint throughout. Office stays open weekdays, work evenings and weekends.','10234 118 St NW, Unit 2','Oliver, Edmonton','$15,000 to $50,000','In 1 to 3 months','business','active',datetime('now','-20 days'),3,datetime('now','-30 days'));
INSERT OR IGNORE INTO bids (id, job_id, contractor_id, total_cents, start_on, days, scope, excludes, warranty, status, created_at) VALUES
 (3,2,11,2840000,'2026-11-15',18,'Frame and board two partition walls and the reception wall, tape and finish, LVP in waiting room (supply and install), prime and paint all walls, evening and weekend work only.','Reception millwork, electrical, permits','1 year on workmanship','accepted',datetime('now','-25 days'));
INSERT OR IGNORE INTO bid_milestones (bid_id, seq, title, amount_cents) VALUES (3,1,'Framing and board',980000),(3,2,'Taping, finish and LVP',1160000),(3,3,'Paint and walkthrough',700000);
INSERT OR IGNORE INTO milestones (id, job_id, seq, title, amount_cents, fee_cents, status, payment_intent, charge_id, transfer_id, funded_at, submitted_at, approved_at, released_at) VALUES
 (1,2,1,'Framing and board',980000,32851,'released','pi_simulated_1','ch_simulated_1','tr_simulated_1',datetime('now','-14 days'),datetime('now','-8 days'),datetime('now','-7 days'),datetime('now','-7 days')),
 (2,2,2,'Taping, finish and LVP',1160000,38884,'disputed','pi_simulated_2','ch_simulated_2',NULL,datetime('now','-6 days'),NULL,NULL,NULL),
 (3,2,3,'Paint and walkthrough',700000,23465,'pending',NULL,NULL,NULL,NULL,NULL,NULL,NULL);
INSERT OR IGNORE INTO agreements (id, job_id, version, body, body_sha256, created_at) VALUES (1,2,1,'PROJECT AGREEMENT  DM-K8M3P (demo text; a real one is written by the platform when a bid is chosen)','demo-fingerprint',datetime('now','-24 days'));
INSERT OR IGNORE INTO signatures (agreement_id, user_id, party, typed_name, body_sha256, ip, signed_at) VALUES (1,3,'customer','Riverbend Dental (Sam Lee)','demo-fingerprint','local',datetime('now','-24 days')),(1,11,'contractor','Marco Builds','demo-fingerprint','local',datetime('now','-23 days'));
INSERT OR IGNORE INTO job_contacts (id, job_id, role, name, company, phone, email, added_by) VALUES
 (1,2,'Project manager','Marco Rossi','Marco Builds Ltd.','780-555-0111','marco@example.test',11),
 (2,2,'Site lead','Andre Lavoie','Marco Builds Ltd.','780-555-0131',NULL,11),
 (3,2,'Permits','City of Edmonton, building permit 2026-118','City of Edmonton','311',NULL,11),
 (4,2,'Electrician','Jen Park','Brightline Electric','780-555-0144',NULL,11),
 (5,2,'Building supply','Commercial desk','Windsor Plywood West','780-555-0190',NULL,11);
INSERT OR IGNORE INTO messages (id, job_id, channel, user_id, body, created_at) VALUES
 (1,2,'all',11,'Both sides signed the agreement. The customer can now fund stage 1.',datetime('now','-23 days')),
 (2,2,'all',3,'Stage 1 is funded. Please keep the front entrance clear for the 7 am cleaners.',datetime('now','-14 days')),
 (3,2,'all',11,'Framing done and boarded. Inspection passed this morning, photos attached to stage 1.',datetime('now','-8 days')),
 (4,2,'all',3,'Looks great. Approved.',datetime('now','-7 days')),
 (5,2,'all',11,'Found water damage under the old waiting-room carpet. Subfloor needs patching before LVP. Opening a ticket.',datetime('now','-2 days')),
 (6,2,'customer',3,'Is the subfloor thing real? Seems convenient.',datetime('now','-1 day'));
INSERT OR IGNORE INTO tickets (id, job_id, milestone_id, opened_by, kind, summary, ask, change_cents, status, draft, draft_by, resolution_cents, created_at) VALUES
 (1,2,2,11,'scope_change','When we pulled the carpet in the waiting room there was water damage to about 60 sq ft of subfloor along the outside wall. LVP cannot go on top of it.','Add a change order to cut out and replace the damaged subfloor: $1,450.',145000,'drafted',
 'Marco Builds found water damage on about 60 square feet of subfloor in the waiting room when the carpet came up. Flooring cannot go over it.

Proposed resolution:
1. Marco Builds posts photos of the damaged area with a tape measure in the shot before any repair, so the size is on the record.
2. The subfloor repair is added as a change order of $1,450, funded by Riverbend Dental before the repair starts.
3. Stage 2 money stays held until the repair is done and the LVP is in.
4. Riverbend Dental may want its building manager to check for the source of the water. That is outside this job.',
 'claude',145000,datetime('now','-2 days'));

-- Job 3: closed, both reviews in (gives Northside Tile a review)
INSERT OR IGNORE INTO jobs (id, ref, customer_id, title, trade, description, address, area, kind, status, awarded_bid_id, closed_at, created_at) VALUES
 (3,'DM-9TT4W',2,'Kitchen backsplash','Flooring and tile','Subway tile backsplash, about 30 sq ft.','4412 Terwillegar Blvd NW','Terwillegar, Edmonton','home','closed',4,datetime('now','-40 days'),datetime('now','-70 days'));
INSERT OR IGNORE INTO bids (id, job_id, contractor_id, total_cents, scope, status, created_at) VALUES (4,3,10,185000,'Supply and install subway tile backsplash, grout, silicone.','accepted',datetime('now','-68 days'));
INSERT OR IGNORE INTO milestones (id, job_id, seq, title, amount_cents, fee_cents, status, funded_at, released_at) VALUES (4,3,1,'Backsplash, complete',185000,9250,'released',datetime('now','-50 days'),datetime('now','-41 days'));
INSERT OR IGNORE INTO reviews (job_id, from_party, from_user, to_user, stars, on_time, body) VALUES (3,'customer',2,10,5,1,'Clean, fast, and the grout lines are perfect. Sent photos every day.'),(3,'contractor',10,2,5,NULL,'Clear about what they wanted. Paid on time.');
