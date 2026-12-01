// Money held for each stage. The customer funds one stage at a time; The Door Men holds it; on approval the
// contractor's part is transferred (Stripe separate charges and transfers) and The Door Men keeps its fee.
// Bank debit (pre-authorized debit) is offered first: on a big job, card processing would cost more than our fee.
import { fail, form, audit, redirect, clean } from "./lib.js";
import { html, money, tag, page, headline } from "./html.js";
import { jobById, mustRole, awardedContractor } from "./access.js";
import { stripe, stripeOn, simulatedOn, verifyWebhook } from "./stripe.js";
import { payout } from "./fees.js";
import { saveUploads, listFiles } from "./files.js";

const gstOn = (env) => !!env.DOORMEN_GST_NUMBER;

export async function stagesOf(env, jobId) {
  return (await env.DB.prepare("SELECT * FROM milestones WHERE job_id = ? ORDER BY seq").bind(jobId).all()).results;
}
const nextToFund = (ms) => ms.find((m) => ["pending", "funding"].includes(m.status) && ms.filter((x) => x.seq < m.seq).every((x) => ["released", "approved", "refunded"].includes(x.status)));

export function moneySection(env, job, ms, role, photos) {
  if (!ms.length) return "";
  const total = ms.reduce((s, m) => s + m.amount_cents, 0);
  const held = ms.filter((m) => ["funded", "submitted", "approved", "disputed"].includes(m.status)).reduce((s, m) => s + m.amount_cents, 0);
  const paid = ms.filter((m) => m.status === "released").reduce((s, m) => s + m.amount_cents, 0);
  const next = job.status === "active" ? nextToFund(ms) : null;
  return html`<section class="card stack" id="money">
    <h2>Money</h2>
    <div class="desk"><div><b>${money(total)}</b><span>Job total</span></div><div><b>${money(held)}</b><span>Held now</span></div><div><b>${money(paid)}</b><span>Paid to contractor</span></div></div>
    <ol class="ms">${ms.map((m) => { const p = payout(m.amount_cents, m.fee_cents, { gst: gstOn(env) }); const shots = photos.filter((f) => f.milestone_id === m.id); return html`<li class="${m.status}">
      <div class="row"><span class="n">${m.seq}</span><span class="t"><b>${m.title}</b>${m.change_ticket_id ? html` <span class="flag">change order</span>` : ""}<br>${tag(m.status)}</span><b>${money(m.amount_cents)}</b></div>
      ${role === "contractor" || role === "admin" ? html`<p class="fine">Door Men fee ${money(p.fee)}${p.feeGst ? html` + GST ${money(p.feeGst)}` : ""} · contractor receives ${money(p.toContractor)}</p>` : ""}
      ${shots.length ? html`<div class="thumbs">${shots.map((f) => html`<a href="/files/${f.id}" target="_blank"><img src="/files/${f.id}" alt="${f.caption || "Photo"}" loading="lazy"></a>`)}</div>` : ""}
      ${role === "customer" && next && next.id === m.id ? html`<form method="post" action="/stages/${m.id}/fund"><button class="btn hi" type="submit">Fund stage ${m.seq}: ${money(m.amount_cents)}</button><p class="fine">Pay by bank debit (recommended) or card. We hold it until you approve this stage.</p></form>` : ""}
      ${role === "contractor" && ["funded"].includes(m.status) ? html`<form method="post" action="/stages/${m.id}/done" enctype="multipart/form-data" class="stack">
        <label class="field">Photos of the finished stage<input type="file" name="photos" accept="image/*" capture="environment" multiple data-shrink required></label>
        <label class="field">Note to the customer<input name="note" placeholder="Rough-in done and inspected. Ready for drywall."></label>
        <button class="btn solid" type="submit">Mark stage ${m.seq} done</button></form>` : ""}
      ${role === "contractor" && m.status === "pending" && job.status === "active" ? html`<p class="fine">Don't start this stage until it shows "Funded, held".</p>` : ""}
      ${role === "customer" && m.status === "submitted" ? html`<div class="chips"><form method="post" action="/stages/${m.id}/approve"><button class="btn hi" type="submit" data-confirm="Approve stage ${m.seq} and release ${money(m.amount_cents)} to the contractor?">Approve and release</button></form><a class="btn" href="/jobs/${job.id}/tickets/new?stage=${m.id}">Something's not right</a></div>` : ""}
      ${role === "admin" && ["funded", "disputed"].includes(m.status) ? html`<form method="post" action="/stages/${m.id}/refund" class="inline"><button class="btn sm ghost" type="submit" data-confirm="Refund ${money(m.amount_cents)} to the customer? This can't be undone.">Refund to customer</button></form>` : ""}
    </li>`; })}</ol>
  </section>`;
}

async function stageCtx(env, user, id, ...roles) {
  const m = await env.DB.prepare("SELECT * FROM milestones WHERE id = ?").bind(Number(id) || 0).first();
  if (!m) fail(404, "We couldn't find that stage.");
  const job = await jobById(env, m.job_id);
  const role = await mustRole(env, user, job, ...roles);
  return { m, job, role };
}

export async function fund(req, env, user, id, site) {
  const { m, job } = await stageCtx(env, user, id, "customer");
  if (job.status !== "active") fail(400, "Both sides need to sign the agreement first.");
  const next = nextToFund(await stagesOf(env, job.id));
  if (!next || next.id !== m.id) fail(400, "Stages are funded one at a time, in order.");
  if (stripeOn(env)) {
    const s = await stripe(env, "POST", "checkout/sessions", {
      mode: "payment",
      payment_method_types: ["acss_debit", "card"],
      payment_method_options: { acss_debit: { currency: "cad", mandate_options: { payment_schedule: "sporadic", transaction_type: job.kind === "business" ? "business" : "personal" } } },
      customer_email: user.email,
      line_items: [{ quantity: 1, price_data: { currency: "cad", unit_amount: m.amount_cents, product_data: { name: `${job.ref} stage ${m.seq}: ${m.title}` } } }],
      payment_intent_data: { transfer_group: job.ref, metadata: { doormen_stage: m.id, job: job.ref } },
      metadata: { doormen_stage: m.id },
      success_url: `${site}/jobs/${job.id}?paid=1#money`,
      cancel_url: `${site}/jobs/${job.id}#money`,
    }, { idempotencyKey: `fund-${m.id}-${Date.now() >> 16}` });
    await env.DB.prepare("UPDATE milestones SET status = 'funding', checkout_id = ? WHERE id = ? AND status IN ('pending','funding')").bind(s.id, m.id).run();
    await audit(env, user, job.id, "fund_started", `stage ${m.seq}`, req);
    return redirect(s.url);
  }
  if (!simulatedOn(env)) fail(503, "Payments aren't switched on yet.");
  return redirect(`/pay/${m.id}`);
}

// Local testing only: a pretend payment page
export async function testPayPage(env, user, id) {
  const { m, job } = await stageCtx(env, user, id, "customer");
  if (!simulatedOn(env)) fail(404, "Not found.");
  return page({ user, title: "Test payment", body: html`<section class="card narrow stack"><p class="label">Test payment · no money moves</p>${headline("Fund stage " + m.seq)}
    <p>${job.ref} · ${m.title}</p><p class="price">${money(m.amount_cents)}</p>
    <form method="post" action="/pay/${m.id}"><button class="btn hi" type="submit">Pay (test)</button></form><p class="fine">On the live site this is Stripe Checkout with bank debit first.</p></section>` });
}
export async function testPay(req, env, user, id) {
  const { m, job } = await stageCtx(env, user, id, "customer");
  if (!simulatedOn(env)) fail(404, "Not found.");
  await markFunded(env, m.id, { pi: "pi_simulated_" + m.id, charge: "ch_simulated_" + m.id });
  await audit(env, user, job.id, "funded_test", `stage ${m.seq}`, req);
  return redirect(`/jobs/${job.id}#money`);
}

async function markFunded(env, stageId, { pi, charge }) {
  const r = await env.DB.prepare("UPDATE milestones SET status = 'funded', payment_intent = ?, charge_id = ?, funded_at = datetime('now') WHERE id = ? AND status IN ('pending','funding')").bind(pi, charge, stageId).run();
  if (r.meta.changes) {
    const m = await env.DB.prepare("SELECT job_id, seq, amount_cents FROM milestones WHERE id = ?").bind(stageId).first();
    const job = await env.DB.prepare("SELECT customer_id FROM jobs WHERE id = ?").bind(m.job_id).first();
    await env.DB.prepare("INSERT INTO messages (job_id, channel, user_id, body) VALUES (?, 'all', ?, ?)").bind(m.job_id, job.customer_id, `Stage ${m.seq} is funded: ${money(m.amount_cents)} is held by The Door Men. The contractor can start this stage.`).run();
  }
}

export async function markDone(req, env, user, id) {
  const { m, job } = await stageCtx(env, user, id, "contractor");
  if (m.status !== "funded") fail(400, "Only a funded stage can be marked done.");
  const fd = await req.formData();
  const ids = await saveUploads(env, req, fd, { user, jobId: job.id, milestoneId: m.id, kind: "done", max: 12 });
  if (!ids.length) fail(400, "Add at least one photo of the finished work.");
  await env.DB.prepare("UPDATE milestones SET status = 'submitted', submitted_at = datetime('now') WHERE id = ? AND status = 'funded'").bind(m.id).run();
  const note = clean(fd.get("note"), 800);
  await env.DB.prepare("INSERT INTO messages (job_id, channel, user_id, body) VALUES (?, 'all', ?, ?)").bind(job.id, user.id, `Stage ${m.seq} (${m.title}) is done${note ? ": " + note : "."} Please check it and approve, or open a ticket if something's not right.`).run();
  await audit(env, user, job.id, "stage_done", `stage ${m.seq}`, req);
  return redirect(`/jobs/${job.id}#money`);
}

export async function approve(req, env, user, id) {
  const { m, job } = await stageCtx(env, user, id, "customer", "admin");
  if (m.status !== "submitted" && !(user.role === "admin" && m.status === "funded")) fail(400, "This stage isn't waiting for approval.");
  const r = await env.DB.prepare("UPDATE milestones SET status = 'approved', approved_at = datetime('now') WHERE id = ? AND status IN ('submitted','funded')").bind(m.id).run();
  if (!r.meta.changes) fail(400, "Already approved.");
  await audit(env, user, job.id, "stage_approved", `stage ${m.seq}`, req);
  await release(env, m.id);
  return redirect(`/jobs/${job.id}#money`);
}

/** Transfer the contractor's part of an approved stage. Safe to call twice. */
export async function release(env, stageId) {
  const m = await env.DB.prepare("SELECT * FROM milestones WHERE id = ?").bind(stageId).first();
  if (!m || m.status !== "approved") return;
  const job = await jobById(env, m.job_id);
  const cid = await awardedContractor(env, job);
  const c = await env.DB.prepare("SELECT stripe_account, payouts_ready FROM contractors WHERE user_id = ?").bind(cid).first();
  if (!c || !c.payouts_ready) return;   // stays approved; released when the contractor connects payouts
  const p = payout(m.amount_cents, m.fee_cents, { gst: gstOn(env) });
  let tr = "tr_simulated_" + m.id;
  if (stripeOn(env)) {
    let charge = m.charge_id;
    if (!charge && m.payment_intent) charge = (await stripe(env, "GET", "payment_intents/" + m.payment_intent)).latest_charge;
    const t = await stripe(env, "POST", "transfers", { amount: p.toContractor, currency: "cad", destination: c.stripe_account, transfer_group: job.ref, source_transaction: charge || undefined, metadata: { doormen_stage: m.id } }, { idempotencyKey: "release-" + m.id });
    tr = t.id;
  }
  await env.DB.prepare("UPDATE milestones SET status = 'released', transfer_id = ?, released_at = datetime('now') WHERE id = ? AND status = 'approved'").bind(tr, m.id).run();
  await env.DB.prepare("INSERT INTO messages (job_id, channel, user_id, body) VALUES (?, 'all', ?, ?)").bind(job.id, job.customer_id, `Stage ${m.seq} approved. ${money(p.toContractor)} is on its way to the contractor.`).run();
  const left = await env.DB.prepare("SELECT COUNT(*) n FROM milestones WHERE job_id = ? AND status NOT IN ('released','refunded')").bind(job.id).first();
  if (!left.n) await env.DB.prepare("UPDATE jobs SET status = 'complete' WHERE id = ? AND status = 'active'").bind(job.id).run();
}

export async function refund(req, env, user, id) {
  const { m, job } = await stageCtx(env, user, id, "admin");
  if (!["funded", "disputed"].includes(m.status)) fail(400, "Only held money can be refunded.");
  if (stripeOn(env)) await stripe(env, "POST", "refunds", { payment_intent: m.payment_intent, metadata: { doormen_stage: m.id } }, { idempotencyKey: "refund-" + m.id });
  await env.DB.prepare("UPDATE milestones SET status = 'refunded' WHERE id = ?").bind(m.id).run();
  await audit(env, user, job.id, "stage_refunded", `stage ${m.seq}`, req);
  return redirect(`/jobs/${job.id}#money`);
}

// Stripe webhook (platform account): checkout.session.completed / async_payment_succeeded / async_payment_failed
export async function webhook(req, env) {
  const body = await req.text();
  const ev = await verifyWebhook(env, req, body);
  const seen = await env.DB.prepare("INSERT OR IGNORE INTO stripe_events (id, type) VALUES (?,?)").bind(ev.id, ev.type).run();
  if (!seen.meta.changes) return new Response("ok");
  const o = ev.data && ev.data.object || {};
  const stage = Number(o.metadata && o.metadata.doormen_stage) || 0;
  if (stage && (ev.type === "checkout.session.async_payment_succeeded" || (ev.type === "checkout.session.completed" && o.payment_status === "paid"))) {
    await markFunded(env, stage, { pi: o.payment_intent, charge: null });
  } else if (stage && ev.type === "checkout.session.async_payment_failed") {
    await env.DB.prepare("UPDATE milestones SET status = 'pending' WHERE id = ? AND status = 'funding'").bind(stage).run();
  }
  return new Response("ok");
}

export { listFiles };
