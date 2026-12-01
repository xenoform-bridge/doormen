// The agreement The Door Men writes from the chosen bid, and native e-signatures.
//
// Native signing is enough here (Alberta Electronic Transactions Act: an electronic signature is valid when the
// parties agree to use one and it can be tied to the person). What we record for each signature: the typed name,
// the signed-in account, the time, IP address and browser, and a SHA-256 fingerprint of the exact text signed.
// Both sides get the same text and fingerprint. No DocuSign needed; add one later only if a commercial client asks.
import { fail, form, clean, audit, redirect, sha256, nowIso, ip, day, when } from "./lib.js";
import { html, raw, money, headline } from "./html.js";
import { jobById, mustRole } from "./access.js";
import { contractorRow } from "./contractors.js";
import { MAX_MILESTONE_DAYS } from "./fees.js";
import { notifyParties } from "./notify.js";
import { AUTO_APPROVE_DAYS as AUTO_DAYS } from "./money.js";
import { paymentTerms } from "./terms.js";
import { pendingProposal } from "./schedule.js";

export function agreementText({ job, customer, contractor, bid, stages, date }) {
  const lines = [
    `PROJECT AGREEMENT AND PAYMENT TERMS  ${job.ref}`,
    `Dated ${date}`,
    ``,
    `THE PARTIES (three parties to this one agreement):`,
    `  1. CUSTOMER: ${customer.name}${customer.customer_kind === "business" ? " (business)" : ""}, ${customer.email}`,
    `  2. CONTRACTOR: ${contractor.business} (${contractor.name}), ${contractor.email}`,
    `  3. THE DOOR MEN, Edmonton, Alberta, which receives the Customer's payments for this job and pays the Contractor`,
    `     when each stage is approved`,
    `JOB SITE: ${job.address || job.area}`,
    ``,
    `This is one agreement with two parts. Part A is between the Customer and the Contractor, about the work.`,
    `Part B is between The Door Men, the Customer and the Contractor, about the money: the Customer pays The Door Men,`,
    `The Door Men holds it, and The Door Men pays the Contractor when a stage is approved.`,
    ``,
    `PART A: THE WORK (between the Customer and the Contractor)`,
    ``,
    `1. THE WORK`,
    `${job.title}. ${bid.scope}`,
    bid.excludes ? `Not included: ${bid.excludes}` : null,
    bid.start_on ? `Planned start: ${day(bid.start_on)}${bid.days ? `, about ${bid.days} days on site` : ""}.` : null,
    bid.warranty ? `Warranty from the Contractor: ${bid.warranty}.` : null,
    ``,
    `2. PRICE AND STAGES`,
    `Total price: ${money(bid.total_cents)} (including GST where the Contractor charges it).`,
    ...stages.map((s) => `  Stage ${s.seq}: ${s.title}  ${money(s.amount_cents)}${s.due_on ? `  (funded by ${day(s.fund_by)}, done by ${day(s.due_on)})` : ""}`),
    `The Customer pays each stage to The Door Men before that stage starts, as Part B says. Each stage is planned to`,
    `take no more than about ${MAX_MILESTONE_DAYS} days. Nothing is paid in cash, directly to the Contractor, or outside the platform.`,
    `When the Contractor marks a stage done, the Customer approves it or opens a ticket within ${AUTO_DAYS} days. If the Customer`,
    `does neither, the stage is approved and released automatically after ${AUTO_DAYS} days.`,
    ``,
    `SCHEDULE: both sides agreed the stages, amounts and dates above before signing. The Customer funds each stage`,
    `by its funded-by date, and the Contractor has it done by its done-by date. If a stage is not funded or not done`,
    `by its date, The Door Men tells both sides and follows up. A date changes only by a change ticket both accept.`,
    ``,
    `3. CHANGES TO THE SCOPE`,
    `The scope and price change only by a written change ticket in The Door Men app that both the Customer and the`,
    `Contractor accept. An accepted change ticket is an amendment to this agreement. Phone calls and texts do not change it.`,
    ``,
    `4. DISAGREEMENTS`,
    `Either side can open a ticket at any time. The Door Men reviews it, proposes a resolution, and sends it to both`,
    `sides. While a ticket about a stage is open, the money for that stage stays held. If the proposal is declined,`,
    `the dispute goes to mediation in Edmonton before anyone goes to court, as B11 says, with the mediation cost split`,
    `equally between the Customer and the Contractor. Held money stays held until both sides agree or a court orders`,
    `otherwise.`,
    ``,
    `5. WHO DOES WHAT`,
    `The Contractor is responsible for the work, its own crew and subcontractors, permits it is hired to pull, safety,`,
    `WCB coverage and liability insurance. The Door Men is not the general contractor and does not do the work.`,
    ``,
    `6. RECORD`,
    `Messages, photos and tickets in the app are the record of the job. Both sides agree to keep job communication there.`,
    ``,
    ``,
    `PART B: PAYMENT TERMS WITH THE DOOR MEN`,
    ``,
    ...paymentTerms(),
    ``,
    `SIGNATURES`,
    `By signing, the Customer and the Contractor agree to Part A with each other, and each agrees to Part B with`,
    `The Door Men. The Door Men is a party to this agreement and agrees to Part B by issuing it, under its name below.`,
    `Everyone agrees to sign electronically.`,
    `  THE DOOR MEN: issued ${date}`,
    `Each signature records the person's name, account, time and a fingerprint of this exact text.`,
  ];
  return lines.filter((l) => l !== null).join("\n");
}

export async function createAgreement(env, job) {
  const customer = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(job.customer_id).first();
  const bid = await env.DB.prepare("SELECT * FROM bids WHERE id = ?").bind(job.awarded_bid_id).first();
  const contractor = await contractorRow(env, bid.contractor_id);
  const stages = (await env.DB.prepare("SELECT m.*, s.fund_by, s.due_on FROM milestones m LEFT JOIN stage_schedule s ON s.milestone_id = m.id WHERE m.job_id = ? ORDER BY m.seq").bind(job.id).all()).results;
  const body = agreementText({ job, customer, contractor, bid, stages, date: nowIso().slice(0, 10) });
  const v = await env.DB.prepare("SELECT COALESCE(MAX(version),0)+1 v FROM agreements WHERE job_id = ?").bind(job.id).first();
  await env.DB.prepare("INSERT INTO agreements (job_id, version, body, body_sha256) VALUES (?,?,?,?)").bind(job.id, v.v, body, await sha256(body)).run();
}

export async function currentAgreement(env, jobId) {
  const a = await env.DB.prepare("SELECT * FROM agreements WHERE job_id = ? ORDER BY version DESC LIMIT 1").bind(jobId).first();
  if (!a) return null;
  a.sigs = (await env.DB.prepare("SELECT s.*, u.name account_name FROM signatures s JOIN users u ON u.id = s.user_id WHERE s.agreement_id = ?").bind(a.id).all()).results;
  return a;
}

export function agreementSection(job, a, role, user, { error = null, typed = null, sum = null } = {}) {
  if (!a) return "";
  const signed = (p) => a.sigs.find((s) => s.party === p);
  const mine = (role === "customer" || role === "contractor") && !signed(role);
  return html`<section class="card stack" id="agreement">
    <h2>Agreement</h2>
    <p>${["customer", "contractor"].map((p) => { const s = signed(p); return html`<span class="sig ${s ? "ok" : ""}">${p === "customer" ? "Customer" : "Contractor"}: ${s ? html`signed by ${s.typed_name}${s.account_name && s.account_name.toLowerCase() !== s.typed_name.toLowerCase() ? ` (account: ${s.account_name})` : ""}, ${when(s.signed_at)}` : "not signed yet"}</span> `; })}</p>
    ${sum ? html`<div class="summary"><p class="label">In plain words</p>
      <p><b>${sum.business}</b> does the work for <b>${money(sum.total)}</b>, in ${sum.stages} stage${sum.stages === 1 ? "" : "s"}${sum.start ? html`, starting about <b>${day(sum.start)}</b>` : ""}${sum.days ? `, about ${sum.days} days on site` : ""}.${sum.warranty ? ` Warranty: ${sum.warranty}.` : ""}</p>
      <p>Changes to the work or the price happen only through a ticket that both sides accept. If you disagree, open a ticket and the money for that stage stays held.</p></div>
    <div class="summary doormen"><p class="label">Your agreement with The Door Men (Part B)</p>
      <p>${role === "contractor" ? "The customer pays The Door Men, not you," : "You pay The Door Men, not the contractor,"} one stage at a time before it starts. We hold it, and pay the contractor (less our fee, which the customer doesn't pay) when the stage is approved, or ${AUTO_DAYS} days after it's marked done if there's no answer and no ticket.</p>
      <p>We refund the customer only if both sides accept that in a ticket, agree to cancel before the stage starts, or a court orders it.</p>
      <p>We're neutral: we hold the money and run tickets, but we don't do the work, aren't the general contractor and don't take either side.</p>
      <p>Disputes about the work are between the customer and the contractor. Each of you agrees not to bring those claims against The Door Men, to cover us if one is brought because of something you did, and that our liability is limited to the money we hold and the fees we received. Any dispute goes to mediation first, and the customer and contractor split the mediation and legal costs half and half; The Door Men pays none (B8 to B12). Rights the law doesn't let anyone give up still apply. <a href="/terms">Read the payment terms</a></p></div>` : ""}
    <details${mine ? raw(" open") : ""}><summary class="btn sm ghost">Read the full agreement, Parts A and B (the text you sign)</summary>
    <pre class="agreement">${a.body}</pre>
    <p class="fine">Fingerprint (SHA-256): <code>${a.body_sha256}</code></p></details>
    ${mine ? html`<form method="post" action="/jobs/${job.id}/sign" class="stack signbox">
      <input type="hidden" name="sha" value="${a.body_sha256}">
      ${error ? html`<p class="err">${error}</p>` : ""}
      <label class="field">Type your full name to sign<input name="typed" required autocomplete="name" value="${typed ?? user.name}"></label>
      <label class="check"><input type="checkbox" name="agree" required> <span>I have read this agreement. I sign Part A with the ${role === "customer" ? "contractor" : "customer"} and Part B with The Door Men, electronically.</span></label>
      <button class="btn hi" type="submit">Sign the agreement</button>
    </form>` : ""}
  </section>`;
}

export async function sign(req, env, user, jobId) {
  const job = await jobById(env, jobId);
  const role = await mustRole(env, user, job, "customer", "contractor");
  if (job.status !== "awarded") fail(400, "This agreement isn't waiting for signatures.");
  const a = await currentAgreement(env, job.id);
  const f = await form(req);
  try { return await signWith(req, env, user, job, role, a, f); }
  catch (e) { if (e.status === 400 || e.status === 409) e.signTyped = f.typed || ""; throw e; }
}

async function signWith(req, env, user, job, role, a, f) {
  if (await pendingProposal(env, job.id)) fail(400, "A change to the stages and dates is waiting for an answer. Accept it or keep the current one, then sign.");
  if (!f.agree) fail(400, "Tick the box to confirm you're signing.");
  if (f.sha !== a.body_sha256) fail(409, "The agreement changed since you opened it. Please read it again.");
  const typed = clean(f.typed, 120);
  // Any full name works (a business account may sign as the person with authority). The account and the typed name are both kept.
  if (!typed || typed.replace(/[^\p{L}]/gu, "").length < 2) fail(400, "Type your full name to sign.");
  await env.DB.prepare("INSERT OR IGNORE INTO signatures (agreement_id, user_id, party, typed_name, body_sha256, ip, user_agent) VALUES (?,?,?,?,?,?,?)")
    .bind(a.id, user.id, role, typed, a.body_sha256, ip(req), (req.headers.get("user-agent") || "").slice(0, 200)).run();
  await audit(env, user, job.id, "signed", role, req);
  const n = await env.DB.prepare("SELECT COUNT(*) n FROM signatures WHERE agreement_id = ?").bind(a.id).first();
  if (n.n >= 2) {
    await env.DB.prepare("UPDATE jobs SET status = 'active' WHERE id = ? AND status = 'awarded'").bind(job.id).run();
    await env.DB.prepare("INSERT INTO messages (job_id, channel, user_id, body) VALUES (?, 'all', ?, ?)").bind(job.id, user.id, "Both sides signed the agreement. The customer can now fund stage 1.").run();
    await notifyParties(env, job, `Both sides signed the agreement for ${job.title}. Next: the customer funds stage 1.`, { except: user.id, link: `/jobs/${job.id}#money` });
  } else {
    await notifyParties(env, job, `The ${role} signed the agreement for ${job.title}. Read it and sign to get started.`, { except: user.id, link: `/jobs/${job.id}#agreement` });
  }
  return redirect(`/jobs/${job.id}#agreement`);
}
