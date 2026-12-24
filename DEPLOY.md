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
   Adds the new tables (updates, password links, questions, reminders, email choices). Safe to run again; nothing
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

**Check it:** open the site on your phone, create a customer account, post a job with a photo.

**Roll back:** `npx.cmd wrangler deployments list`, then `npx.cmd wrangler rollback <id>`. The database is never
changed by a rollback.

## Update of 2026-12-24 (invited bids)

If the site was never deployed, do the first-time steps at the top; they include this. In step 7 use the name trades should
see ("From Joseph at The Door Men" comes from it). If it was deployed before, paste these one at a time:

1. `git pull`
   Gets the new version.
2. `npm.cmd test`
   Runs the checks. All must pass.
3. `npm.cmd run db:remote`
   Adds the invited bid tables. Nothing is removed. Safe to run again.
4. `npx.cmd wrangler deploy`
   Publishes it.

**Check it:** sign in, open **Bids** in the menu, make a small job with one photo and yourself as the trade, then open the link in a
private window on your phone, sign it, and see the bid arrive on your side.

**Roll back:** `npx.cmd wrangler rollback`. The new tables can stay; the older version doesn't use them.
