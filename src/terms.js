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
    `B8. RELEASE AND WAIVER`,
    `A disagreement about the work, materials, price, delays, permits, defects, damage or anything else under Part A`,
    `is between the Customer and the Contractor. The Customer and the Contractor each release, waive and forever`,
    `discharge The Door Men and its owners, directors, officers, staff and agents (the "Door Men Parties") from any and`,
    `all claims, demands, actions and causes of action, known or unknown, arising out of or related to the work or any`,
    `dispute between the Customer and the Contractor. This release does not cover a claim that The Door Men did not`,
    `hold, pay out or refund money as Part B says.`,
    ``,
    `B9. INDEMNITY AND HOLD HARMLESS`,
    `The Customer and the Contractor each agree to indemnify, defend and hold harmless the Door Men Parties from and`,
    `against any and all claims, demands, actions, suits, proceedings, losses, damages, liabilities, costs and expenses`,
    `(including legal fees on a solicitor and own client basis) arising out of or related to: (a) that party's breach`,
    `of this agreement; (b) that party's acts or omissions, or those of anyone it brings to the job; or (c) any claim`,
    `that the other side or anyone else brings about the work or about that party. The Contractor's indemnity also`,
    `covers the work itself, its crew, subcontractors and suppliers, injury and property damage on the job, WCB, and`,
    `any lien or claim by its subcontractors or suppliers. B8 and B9 survive the end of the job and of this agreement.`,
    ``,
    `B10. LIMIT OF THE DOOR MEN'S LIABILITY`,
    `The Door Men's total liability for anything to do with this job is limited to (a) any held money it has not paid`,
    `out or refunded as Part B says, plus (b) the fees The Door Men received for this job. The Door Men is not liable`,
    `for indirect or consequential losses, lost profits or delay costs.`,
    ``,
    `B11. MEDIATION FIRST, AND WHO PAYS THE COSTS`,
    `Any dispute about this job, whether between the Customer and the Contractor or involving The Door Men, starts as`,
    `a ticket in the app. If the ticket doesn't settle it within 30 days, it goes to mediation in Edmonton before`,
    `anyone starts a court action, except where a party needs urgent court relief.`,
    `The mediator's fees and costs are split equally between the Customer and the Contractor. All legal fees and`,
    `costs of a dispute that The Door Men incurs, including when it is named in a claim, are also split equally`,
    `between the Customer and the Contractor, unless B9 makes one of them responsible for all of it. Each of the`,
    `Customer and the Contractor pays its own lawyer. The Door Men pays no mediation or legal costs of a dispute.`,
    ``,
    `B12. WHAT THESE PROTECTIONS DON'T TAKE AWAY`,
    `B8 to B11 do not limit liability for fraud, gross negligence or wilful misconduct, or any right that the law does`,
    `not allow to be limited, including a consumer's rights under Alberta law. If a court finds part of Part B can't be`,
    `enforced, the rest still applies.`,
    ``,
    `B13. IF THE DOOR MEN STOPS OPERATING`,
    `Money held at that time is paid out or refunded under B4 and B5, and the record of the job is given to both sides.`,
    ``,
    `B14. LAW`,
    `The laws of Alberta apply.`,
  ];
}

export function termsPage(user) {
  return page({ user, title: "Payment terms", body: html`<section class="card narrow stack">
    <p class="label">Your agreement with The Door Men</p>${headline("How we hold your money")}
    <div class="summary"><p><b>In plain words:</b> you pay The Door Men for one stage at a time. We hold it and pay the contractor when you approve that stage, or ${AUTO_RELEASE_DAYS} days after it's marked done if you don't answer and haven't opened a ticket. If you both agree on a refund, or a court orders one, we refund you. Customers pay us no fee.</p><p><b>Disputes about the work are between you and the other side.</b> You both agree not to bring those claims against The Door Men, to cover us if one is brought because of something you did, and that our liability is limited to the money we hold and the fees we received. Any dispute goes to mediation before court, and the customer and contractor split the mediation and legal costs half and half; The Door Men pays none. If you disagree with something we did, open a ticket first. Rights the law doesn't let anyone give up, like your consumer rights, still apply.</p></div>
    <p>These terms are Part B of every job agreement. When you sign the agreement for a job, you agree to them with The Door Men, as well as agreeing to the work with your contractor.</p>
    <pre class="agreement">${paymentTerms().join("\n")}</pre>
    <p class="fine">Draft for review by a lawyer before launch.</p>
  </section>` });
}
