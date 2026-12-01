# Changes

## 2026-12-01: scheduled stages and releases

Roxanne's ask: scheduled milestones and fund releases that both sides set and agree, as many as they want, so a job
can't get out of control.

- The bid now has days for each stage; with the start date they set a fund-by and a done-by date for every stage.
- Before signing, either side can propose a change to the stages, amounts and dates (any number of stages, each 30
  days or less, adding up to the price). It takes effect only when the other side accepts; signing waits until then.
  Accepting issues a new agreement version with the dates in it.
- The agreement lists each stage's dates and says a date changes only by a change ticket both accept.
- Late stages (not funded or not done by the date): both sides and the desk are told once, the stage shows "Late" on
  the job, and the desk has a "Late stages" list. Nothing moves money on its own (Roxanne's choice).
- New tables: `migrations/0004_schedule.sql`.

## 2026-12-01: protections for The Door Men in Part B

Roxanne's ask: the customer and contractor indemnify The Door Men in a dispute, worded like lending contracts.

- Part B now has B8 release and waiver (disputes about the work are between customer and contractor), B9 indemnity,
  defend and hold harmless (legal fees included; the contractor also covers the work, crew, injury and liens), B10
  limit of liability (held money plus fees received), B11 ticket and mediation first for any dispute, with the
  mediation and The Door Men's legal costs split equally between customer and contractor, and B12 what isn't taken away
  (fraud, gross negligence, rights the law won't let anyone give up).
- Shown in plain words on every agreement and on `/terms`. Added to the lawyer questions in DEPLOY.md.

## 2026-12-01: customers pay The Door Men

Roxanne's decision: The Door Men holds customer funds. The customer pays The Door Men, The Door Men pays the
contractor when a stage is approved, and the customer (and the contractor) also agree with The Door Men.

- The agreement now has two parts. Part A is the work, between customer and contractor. Part B is the payment terms
  between The Door Men and each of them (`src/terms.js`): you pay The Door Men, it holds one stage at a time, and when
  it pays out or refunds. Signing covers both, and the sign box says so.
- Part B is shown in plain words on every agreement, on its own page (`/terms`), next to the fund button, on Stripe
  Checkout, in the footer, on How it works, and in the sign-up and post-a-job tick box.
- The money flow itself didn't change: the charge was already to The Door Men's Stripe account, with a transfer to
  the contractor on approval.
- DEPLOY.md: set Stripe payouts to manual so held money stays put, and five questions for the lawyer.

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
