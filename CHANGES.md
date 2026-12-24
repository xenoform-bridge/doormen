# Changes

## 2026-12-24: invited bids, the front door

- The Door Men can send a job straight to trades it knows. Each trade gets a private link, no account: photos of each repair,
  one price, two dates, a name and a finger signature. It saves as a signed PDF. No payments in this step.
- The desk side is at `/desk/bids`, behind the admin sign-in: make a job, get each trade's link and text, compare, ask, approve and sign.
- A trade sees the job and their own bid, nothing else (`tradeView` in src/invites.js is the one place that decides). The private
  note, other bids, how many trades were asked and contact details never leave the desk. These invited trades do see the street address.
- Links are 24 random letters; only a hash is kept. Asking for a link again makes another, and the first keeps working. Taking a
  trade off, or deleting the job, stops its links.
- Each signature is added, never written over, with the job as it stood when it was signed. One approval per job.
- Colours are The Door Men's own green, cream, copper and gold, in public/bids/style.css.
- Grows into the full platform: `invite_jobs.platform_job_id` and `invite_trades.contractor_id` are ready for joining an invited
  job or trade to the marketplace. Nothing fills them yet.
- New: migrations/0005_invited_bids.sql, src/invites.js, public/bids/. Changed: src/worker.js (routes), src/html.js (a Bids link).
- Deploy: see "Update of 2026-12-24" in DEPLOY.md.

## 2026-12-24 Key guard: no key in the code, or in the name of a secret
- tools/key-guard.mjs looks for keys and tokens (Anthropic, OpenAI, Stripe, GitHub, Cloudflare, Google, AWS and others). It runs on every
  pull request (.github/workflows/key-guard.yml) and before every publish ([build] in wrangler.toml), and stops both if it finds one.
- Before a publish it also reads the NAMES of this Worker's secrets, because that is where a key was found on XenoBridge.
- It can't catch a password with no recognizable shape, or a key typed straight into a service's own website.
- A made-up key in a test needs "key-guard: ok" in a comment on that line.

## 2026-12-24: sign-in upkeep

- Ten wrong passwords for one account in 15 minutes pause its sign-in for 15 minutes, the same as Mytix. "Forgot your
  password?" still works meanwhile, and people already signed in stay signed in.
- After signing in, people go to a page on this site or to their usual start page.
- No database change, no new setting. Files: src/auth.js, src/lib.js, test/run.mjs (two new checks).
- Deploy (PowerShell in the site folder, one line at a time):
  - `git pull` gets the change.
  - `npm.cmd test` runs the checks; all must pass.
  - `npx.cmd wrangler deploy` puts it live.
  - Check: sign out, open a job link, sign in, and see that it opens the job.
  - Roll back: `npx.cmd wrangler rollback` puts the previous version back at once.

## 2026-12-01: second pass, easier still

- Every job opens with "Your next step": one line saying what this person should do now, with the button.
- Dates and times read in words, in Edmonton time ("Sun, Dec 6, 9:04 PM"), not "2026-12-06 04:04".
- The agreement has an "In plain words" summary on top; the full text you sign is underneath.
- Comparing two or more bids starts with a side-by-side table: price, start, days, warranty, reviews, checks.
- Fixed things that looked broken: unreadable "On hold" label, big empty trade checkboxes, the tiny trades filter,
  stage names cut off on the bid form, cut-off chat tabs, the big grey box for jobs without photos.
- Clearer: tickets show "With The Door Men" to customers and contractors; contacts get Call and Email buttons (no
  Message button that only jumped to the group chat); approved checks no longer also say "needed".
- Add to home screen: an install bar on My jobs, Find work and Updates (Android prompt, iPhone Share tip), with
  home-screen icons. Nothing about jobs is stored on the phone.
- Email choices on the Updates page: everything, only what needs me (no chat or new-job emails), or nothing.
  Password links are always emailed. New table: `migrations/0003_email_choice.sql`.

## 2026-12-01: easier to use

From a walk through the site looking for what makes it hard or discouraging to use.

- Updates: everything someone needs to act on (new bid, award, signatures, funded, done, approved, paid, tickets,
  questions, vetting, messages on the job) shows in an Updates list with a count in the menu, and is emailed through
  Resend, the same way Possession Day sends mail, once `RESEND_API_KEY` and `MAIL_FROM` are set. Messages work like
  the XenoBridge chats: the other side hears about it and replies in the loop, so the record stays on the job.
  Approved trades hear about new jobs in their trade.
- Signing in lasts 30 days (or 14 days without a visit) instead of ending when the browser closes.
- Forgot password: a one-hour link, used once. The desk can make a link for someone who calls in.
- A visitor can post a job and make their account in the same form.
- The bid, ticket and signing forms keep everything typed when something's missing; stage names start blank, with hints.
- The job board lists jobs in the areas a contractor covers first, and hides jobs whose bidding has closed.
- Bidders ask questions before bidding; the customer's answers show to every bidder, never who asked.
- Customers can change the job, give it 7 more days, or cancel it while it takes bids. Bids close on the date.
- A finished stage gets reminders on day 3 and 6 and is approved automatically on day 7 unless a ticket is open.
  The agreement says so (new agreements only). A daily run (cron, 9 AM Edmonton) does this.
- Contractors are told when an approved stage waits on payouts, and it's paid the moment they connect.
- After a stage is approved the customer is prompted to fund the next one; the contractor can ask them to (once a day).
- Signing takes any full name (a business can sign as the person with authority); the account is shown beside it.
- Contractor cards show years in business and "New here" until their first review.
- Contractors waiting for vetting can open jobs and ask questions; they can bid once approved.
- New database tables: `migrations/0002_ease.sql` (notifications, password links, questions, reminders).

## 2026-12-01: first version

Built from the platform brief (Chrys's shared conversation, Sep 29) for an Alberta launch, Edmonton first.

- Customers (home or business) post a job with photos taken in the app; photos are shrunk on the phone before upload.
- Contractors apply, send their checks (ID, insurance, WCB, licence, trade ticket, background, references) and get
  badges once the desk verifies them. ID + insurance + WCB = "Door Men verified". Expired checks show as warnings.
  Customers also see reviews (only from paid jobs), jobs done, on-time rate and ticket count.
- Vetted contractors bid in stages; the customer compares bids side by side and chooses one.
- The platform writes the agreement; both sides sign natively (typed name, SHA-256 fingerprint of the exact text,
  time, IP, browser). No DocuSign.
- Money per stage: funded one at a time (bank debit first), held, released to the contractor on approval minus the
  tiered fee (5% / 3% / 1.5%). Test pay page until Stripe is switched on.
- The loop on every job: one thread for everyone, a private line from each side to the desk, and a who-to-talk-to
  list by role (project manager, plumber, electrician, permits, engineer, suppliers) with call buttons.
- Resolution tickets: either side opens one (stage money stays held); Claude drafts a resolution at once; the owner
  edits and approves it at the desk; both sides accept or decline. Accepted price changes become change-order stages.
- Reviews from both sides close the loop. Desk: what needs you today, vetting, reports (7 days, 30 days, 12 months
  against the period before).

Not built yet: text-message notifications, automatic reminders
for expiring insurance, R2 storage for big files, a real trust account for stages longer than about 30 days, the
contractor and trade-business contact list and marketing funnel, pitch decks, SEO pages, and the legal review of the
agreement and privacy wording.
