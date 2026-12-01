# The Door Men: rules for Claude

Bidding platform (Cloudflare Worker `doormen`, D1 `doormen-db`), plain JavaScript, no framework.

- **Never deploy** and never ask for or add secrets (SETUP_TOKEN, ANTHROPIC_API_KEY, STRIPE_SECRET_KEY,
  STRIPE_WEBHOOK_SECRET live on Cloudflare only). Roxanne deploys by hand from her PC after reviewing.
- Stripe: test mode only. `src/stripe.js` refuses live keys unless STRIPE_LIVE = "yes"; don't change that without
  Roxanne's go-ahead.
- Every fee number comes from `src/fees.js`. Don't compute fees anywhere else (the bid form's preview in
  `public/app.js` mirrors it and must be kept in step).
- Money moves only in `src/money.js`. A stage's status changes with a guarded UPDATE (`WHERE status = ...`) so a
  double tap or a replayed webhook can't pay twice.
- The Door Men is a neutral facilitator. Never word it as representing either side or as the general contractor.
- Nothing from a ticket reaches the customer or contractor until the owner approves it at the desk.
- Privacy (Alberta PIPA): bidders never see the street address or the customer's contact details; private lines are
  seen only by that side and the desk. Don't log personal data.
- Database changes: a new file in `migrations/`, additive only, safe to run twice. Never drop or rewrite data.
- Seed data: `seed/demo.sql` is local only, never on the live database.
- Look: the Possession Day brand system (Archivo Black + Inter, ink / paper / warm, one orange, gold full stop),
  phone first. Wording: short, warm, plain sentences.
- Add or update a check in `test/run.mjs` and run `npm test` (all must pass). Add a short entry at the top of CHANGES.md.
- Deploy notes for Roxanne: PowerShell lines to paste one at a time (`npm.cmd`, `npx.cmd`), what each does, how to
  check, how to roll back.
