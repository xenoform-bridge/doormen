# Changes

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

Not built yet: email and text notifications (nothing is sent yet; everything shows in the app), automatic reminders
for expiring insurance, R2 storage for big files, a real trust account for stages longer than about 30 days, the
contractor and trade-business contact list and marketing funnel, pitch decks, SEO pages, and the legal review of the
agreement and privacy wording.
