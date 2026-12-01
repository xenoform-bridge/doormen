# The Door Men

A bidding platform for Edmonton homes and businesses. Customers post a job with photos from their phone; vetted
contractors bid in stages; the customer picks one; both sign one agreement on their phones; the customer funds one
stage at a time and The Door Men holds it until the customer approves the work. Changes and disagreements go through
written tickets: Claude drafts a fair resolution, the owner approves it at the desk, and both sides accept or decline.
The Door Men is a neutral facilitator, like a brokerage in a real estate deal, not the general contractor.

Cloudflare Worker `doormen` + D1 `doormen-db`, plain JavaScript, no framework. Same house style as Mytix and
XenoBridge, and it reuses their pieces: Mytix's helpers, Stripe client and test harness; the XENOloop idea of seats
and loops; the Possession Day brand look.

## How it fits together

| Piece | Where |
| --- | --- |
| Tables | `migrations/0001_init.sql` |
| Accounts (customer, contractor, admin), sign-in | `src/auth.js`, `src/lib.js` |
| Who sees what on a job (customer, chosen contractor, bidders, desk) | `src/access.js` |
| Contractor profile, checks (ID, insurance, WCB, licence, trade ticket, background, references), credibility badges, payouts | `src/contractors.js` |
| Post a job, job board, My jobs, the job page | `src/jobs.js` |
| Bids in stages, comparing, choosing | `src/bids.js` |
| Agreement text and native e-signatures (typed name + SHA-256 fingerprint + time, IP, browser) | `src/agreement.js` |
| The fee (5% / 3% / 1.5% tiers, out of the contractor's payout) | `src/fees.js` (one place, pure functions) |
| Money per stage: fund, mark done with photos, approve, release, refund, Stripe webhook | `src/money.js`, `src/stripe.js` |
| The loop: job thread, private lines to the desk, who-to-talk-to contacts | `src/loop.js` |
| Resolution tickets, Claude drafts, approval desk, change orders | `src/tickets.js` |
| Desk, vetting, reports | `src/desk.js` |
| Photos (shrunk on the phone, stored in D1, access-checked) | `src/files.js`, `public/app.js` |
| Look | `public/styles.css` |

**Money.** Stripe Connect, separate charges and transfers. The customer pays a stage to The Door Men's platform
account (bank debit offered first, then card). On approval The Door Men transfers the contractor's part to their
Express account and keeps its fee. Stages are funded one at a time so no payment is held long. Until
`PAYMENTS = "stripe"` the app uses a test pay page (`ALLOW_SIMULATED_PAYMENTS = "yes"`). Only Stripe test keys are
accepted unless `STRIPE_LIVE = "yes"`.

## Try it on your computer

    node test/preview-server.mjs      # http://localhost:8788, demo data, no Cloudflare needed

Sign in with any of these (password `Demo-pass-2026`): `pat@example.test` (homeowner), `sam@example.test` (dental
office), `dana@example.test` and `marco@example.test` (vetted contractors), `jess@example.test` (waiting for vetting),
`office@doormen.test` (The Door Men desk).

## Tests

    npm test     # Node 22+. In-memory database, fake Stripe and fake Claude. No network.

Deploying: see `DEPLOY.md`.
