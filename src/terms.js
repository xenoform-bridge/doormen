// The Door Men's own terms with the customer and the contractor: The Door Men takes the customer's payment for each
// stage, holds it, and pays the contractor when the stage is approved (Roxanne, 2026-12-01: "they pay us and then we
// pay the contractor", and the customer enters into an agreement with The Door Men too).
// These lines are Part B of every agreement (so they are signed and fingerprinted with it) and shown on /terms.
// DRAFT: for review by Roxanne's lawyer before real customers use it (see DEPLOY.md, "Before real money").
import { page, html, headline } from "./html.js";
import { feeText } from "./fees.js";

export const AUTO_RELEASE_DAYS = 7;   // keep equal to AUTO_APPROVE_DAYS in money.js (checked in test/run.mjs)

export function paymentTerms() {
  return [
    `B1. WHO THIS IS BETWEEN`,
    `The Door Men is a party to this agreement. Part B is between The Door Men, the Customer and the Contractor.`,
    ``,
    `B2. YOU PAY THE DOOR MEN`,
    `The Customer pays each stage to The Door Men, not to the Contractor. The Customer funds a stage before it starts,`,
    `by bank debit or card through The Door Men's payment processor (Stripe).`,
    ``,
    `B3. THE DOOR MEN HOLDS IT`,
    `The Door Men holds each stage's money from the day it is funded until it is paid to the Contractor or refunded to`,
    `the Customer. It is held in The Door Men's payment account, recorded separately from The Door Men's own money,`,
    `and used for nothing else. Only one stage is held at a time. No interest is paid on held money.`,
    ``,
    `B4. WHEN THE DOOR MEN PAYS THE CONTRACTOR`,
    `The Door Men pays a stage's amount, less its fee, to the Contractor's bank account when any one of these happens:`,
    `  (a) the Customer approves the stage in the app;`,
    `  (b) ${AUTO_RELEASE_DAYS} days pass after the Contractor marks the stage done, with no approval and no ticket open;`,
    `  (c) a ticket resolution that both the Customer and the Contractor accept says to; or`,
    `  (d) a court orders it.`,
    `The Contractor is paid for a stage when The Door Men pays it, not when the Customer funds it.`,
    ``,
    `B5. WHEN THE DOOR MEN REFUNDS THE CUSTOMER`,
    `The Door Men refunds held money to the Customer when a ticket resolution both sides accept says to, when both sides`,
    `agree to cancel before the stage starts, or when a court orders it.`,
    ``,
    `B6. FEES`,
    `The Customer pays no fee to The Door Men. ${feeText({ whose: "the Contractor's" })} The Door Men pays the payment processing costs.`,
    ``,
    `B7. WHAT THE DOOR MEN IS AND ISN'T`,
    `The Door Men holds and pays out the money, writes this agreement, runs tickets and keeps the record. It is neutral:`,
    `it does not represent the Customer or the Contractor, it is not the general contractor, it does not do, supervise`,
    `or guarantee the work, and it is not a party to Part A. A resolution The Door Men proposes on a ticket is only a`,
    `proposal until both sides accept it. The Door Men pays out or refunds only as B4 and B5 say.`,
    ``,
    `B8. LIMITS`,
    `The Door Men's responsibility under Part B is to hold, pay out and refund the money as these terms say. It is not`,
    `responsible for the work, materials, delays, permits or anything else under Part A.`,
    ``,
    `B9. IF THE DOOR MEN STOPS OPERATING`,
    `Money held at that time is paid out or refunded under B4 and B5, and the record of the job is given to both sides.`,
    ``,
    `B10. LAW`,
    `The laws of Alberta apply.`,
  ];
}

export function termsPage(user) {
  return page({ user, title: "Payment terms", body: html`<section class="card narrow stack">
    <p class="label">Your agreement with The Door Men</p>${headline("How we hold your money")}
    <div class="summary"><p><b>In plain words:</b> you pay The Door Men for one stage at a time. We hold it and pay the contractor when you approve that stage, or ${AUTO_RELEASE_DAYS} days after it's marked done if you don't answer and haven't opened a ticket. If you both agree on a refund, or a court orders one, we refund you. Customers pay us no fee.</p></div>
    <p>These terms are Part B of every job agreement. When you sign the agreement for a job, you agree to them with The Door Men, as well as agreeing to the work with your contractor.</p>
    <pre class="agreement">${paymentTerms().join("\n")}</pre>
    <p class="fine">Draft for review by a lawyer before launch.</p>
  </section>` });
}
