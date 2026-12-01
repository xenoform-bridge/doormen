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

**Check it:** open the site on your phone, create a customer account, post a job with a photo.

**Roll back:** `npx.cmd wrangler deployments list`, then `npx.cmd wrangler rollback <id>`. The database is never
changed by a rollback.
