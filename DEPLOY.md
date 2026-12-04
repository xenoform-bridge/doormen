# Deploying The Door Men (first time)

Paste these in PowerShell one line at a time, from the folder where you cloned this repo.
Nothing here touches Possession Day, Mytix or XenoBridge.

1. `npm.cmd install`
   Installs Wrangler (Cloudflare's tool).
2. `npx.cmd wrangler login`
   Opens the browser to sign in to the Cloudflare account this should live on.
3. `npx.cmd wrangler d1 create doormen-db`
   Creates the database. Copy the `database_id` it prints into `wrangler.toml` (replace the zeros).
4. `npm.cmd run db:remote`
   Creates the tables. Safe to run again.
5. `npx.cmd wrangler secret put SETUP_TOKEN`
   Type any long phrase. You use it once in step 7.
6. `npx.cmd wrangler deploy`
   Publishes the site at `doormen.<your-account>.workers.dev`. It starts with the test pay page on, so no real money moves.
7. Create your desk account once (replace the parts in angle brackets):
   `Invoke-RestMethod -Method Post -Uri https://doormen.<your-account>.workers.dev/setup -Body @{token='<SETUP_TOKEN>'; name='<your name>'; email='<your email>'; password='<a strong password>'}`
   Then sign in at `/signin`. You land on the desk.

Optional, any time after:

- Claude drafting tickets: `npx.cmd wrangler secret put ANTHROPIC_API_KEY`. Without it, tickets get a plain starter draft.
- Stripe (test mode): `npx.cmd wrangler secret put STRIPE_SECRET_KEY` (sk_test_...), add a webhook in Stripe to
  `https://<site>/stripe/webhook` for `checkout.session.completed`, `checkout.session.async_payment_succeeded` and
  `checkout.session.async_payment_failed`, then `npx.cmd wrangler secret put STRIPE_WEBHOOK_SECRET`. In
  `wrangler.toml` set `PAYMENTS = "stripe"` and delete the `ALLOW_SIMULATED_PAYMENTS` line, then deploy again.
- Domain: add thedoormen.ca (or the name you pick) under the Worker's Settings, Domains & Routes, and set `SITE_URL`.

## Update of 2026-12-01 (easier to use)

If the site was already deployed before this update, paste these one at a time:

1. `git pull`
   Gets the new version.
2. `npm.cmd run db:remote`
   Adds the new tables (updates, password links, questions, reminders, email choices, stage dates). Safe to run again; nothing
   is removed.
3. `npx.cmd wrangler deploy`
   Publishes it and switches on the daily run at 9 AM Edmonton (reminders, and approving finished stages after 7 days).

Email alerts (same Resend account as Possession Day), any time:

4. In Resend, add and verify the domain you'll send from (for example thedoormen.ca).
5. In `wrangler.toml`, under `[vars]`, remove the `#` in front of `SITE_URL` and `MAIL_FROM` and put in your domain
   and sender, then `npx.cmd wrangler secret put RESEND_API_KEY` and paste the Resend key. Deploy again.
   Until then, alerts wait in each person's Updates list and nothing is emailed.

**Check the update:** sign out, open Post a job and fill it in without an account; you land on your new job.
Sign in on your phone, close the browser, open it again: you're still signed in. The menu shows Updates.

## Before real money

Customers pay The Door Men, and The Door Men holds each stage and pays the contractor on approval (Part B of every
agreement, and the page `/terms`). Stripe keeps the held money in The Door Men's Stripe balance until the app pays the
contractor. Two things to set up in Stripe before going live:

- **Payouts to your own bank: set them to manual** (Stripe Dashboard, Settings, Payouts). Otherwise Stripe sends the
  held customer money to your bank on its normal schedule. With manual payouts, pay out only what you've earned: the
  Desk's Reports page shows fees earned, and the Desk shows the money held.
- Ask Stripe to confirm your account can hold funds for one stage at a time (up to about 30 days each, longer when a
  ticket is open) on separate charges and transfers in Canada.

Questions for your lawyer (the app doesn't answer these):

1. Part B (`src/terms.js`): the holding, paying-out and refund rules, the limits clause, and the legal name of the
   business that signs it.
2. Holding customer money: does The Door Men need to register with the Bank of Canada under the Retail Payment
   Activities Act, or with FINTRAC, or does an exclusion apply? Does it need a trust account instead of a Stripe balance?
3. Alberta's Prepaid Contractor rules (Consumer Protection Act): does collecting a stage before the work is done need a
   prepaid contracting licence, for The Door Men or for the contractors?
4. Prompt Payment and Construction Lien Act: the 10% holdback and the 60-day lien period. Who keeps the holdback, and
   does paying The Door Men count as paying the contractor?
5. That holding the money keeps The Door Men neutral and not the general contractor or the owner's agent.
6. The protections in Part B (B8 release and waiver, B9 indemnity and hold harmless, B10 limit of liability, B11
   ticket then mediation first, with mediation and The Door Men's legal costs split equally between customer and
   contractor, B12 carve-outs). They are modelled on lending-contract wording. Are they enforceable
   against homeowners under Alberta's Consumer Protection Act (unfair practices), and does the electronic sign-up
   show them clearly enough? No clause makes The Door Men impossible to sue; ask what else (insurance, a separate
   company holding the money) would help.

**Check it:** open the site on your phone, create a customer account, post a job with a photo.

**Roll back:** `npx.cmd wrangler deployments list`, then `npx.cmd wrangler rollback <id>`. The database is never
changed by a rollback.
