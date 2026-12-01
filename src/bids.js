// Bids: a contractor prices the scope in milestones; the customer compares and picks one.
import { fail, form, clean, audit, redirect, dollarsToCents } from "./lib.js";
import { html, money, tag } from "./html.js";
import { jobFee, splitFee, feeText, MAX_MILESTONE_DAYS } from "./fees.js";
import { jobById, mustRole } from "./access.js";
import { credibility, badges, statsLine } from "./contractors.js";
import { createAgreement } from "./agreement.js";

export const MAX_STAGES = 8;

export async function bidsFor(env, jobId) {
  const bids = (await env.DB.prepare("SELECT b.*, c.business, u.name FROM bids b JOIN contractors c ON c.user_id = b.contractor_id JOIN users u ON u.id = b.contractor_id WHERE b.job_id = ? ORDER BY b.status = 'withdrawn', b.total_cents").bind(jobId).all()).results;
  for (const b of bids) b.stages = (await env.DB.prepare("SELECT * FROM bid_milestones WHERE bid_id = ? ORDER BY seq").bind(b.id).all()).results;
  return bids;
}

export function bidForm(job, mine) {
  const st = mine ? mine.stages : [{ title: "Deposit and materials", amount_cents: 0 }, { title: "Rough-in / main work", amount_cents: 0 }, { title: "Finish and walkthrough", amount_cents: 0 }];
  const rows = [...st, ...Array(Math.max(0, MAX_STAGES - st.length)).fill(null)].slice(0, MAX_STAGES);
  return html`<form method="post" action="/jobs/${job.id}/bid" class="card stack" data-bidform>
    <h2>${mine ? "Change your bid" : "Your bid"}</h2>
    <label class="field">What's included<textarea name="scope" required placeholder="Remove old tub surround, waterproof, tile to ceiling with customer's tile, new valve trim, haul away debris.">${mine?.scope || ""}</textarea></label>
    <label class="field">Not included<input name="excludes" value="${mine?.excludes || ""}" placeholder="Tile purchase, permit fees, drywall outside the tub area"></label>
    <div class="two"><label class="field">Can start<input name="start_on" type="date" value="${mine?.start_on || ""}"></label><label class="field">Days on site<input name="days" inputmode="numeric" value="${mine?.days || ""}"></label></div>
    <label class="field">Warranty you give<input name="warranty" value="${mine?.warranty || ""}" placeholder="1 year on workmanship"></label>
    <fieldset class="field"><legend>Stages and what each costs (the customer funds one stage at a time)</legend>
      <div class="stages">${rows.map((s, i) => html`<div class="stage${s || i < 3 ? "" : " more"}"><span class="n">${i + 1}</span><input name="t${i}" placeholder="Stage ${i + 1}" value="${s?.title || ""}"><input name="a${i}" inputmode="decimal" placeholder="$" value="${s && s.amount_cents ? (s.amount_cents / 100).toFixed(2).replace(/\.00$/, "") : ""}" data-amt></div>`)}</div>
      <button class="btn sm ghost" type="button" data-morestages>Add a stage</button>
    </fieldset>
    <p class="calc">Bid total <b data-total>$0</b> · Door Men fee <b data-fee>$0</b> · You receive <b data-net>$0</b></p>
    <p class="fine">${feeText()} Keep each stage to about ${MAX_MILESTONE_DAYS} days of work: money is held for one stage at a time. Prices include GST if you charge it.</p>
    <button class="btn hi" type="submit">${mine ? "Update my bid" : "Send my bid"}</button>
  </form>`;
}

export async function submitBid(req, env, user, jobId) {
  const job = await jobById(env, jobId);
  await mustRole(env, user, job, "bidder");
  if (job.status !== "open") fail(400, "This job isn't taking bids any more.");
  const c = await env.DB.prepare("SELECT status FROM contractors WHERE user_id = ?").bind(user.id).first();
  if (!c || c.status !== "approved") fail(403, "Our office vets every contractor before they can bid. We'll email you when you're approved.");
  const f = await form(req);
  const scope = clean(f.scope, 3000); if (!scope) fail(400, "Describe what's included.");
  const stages = [];
  for (let i = 0; i < MAX_STAGES; i++) {
    const t = clean(f["t" + i], 120), a = String(f["a" + i] || "").trim().replace(/,/g, "");
    if (!t && !a) continue;
    if (!t || !a) fail(400, `Stage ${i + 1} needs both a name and an amount.`);
    const cents = dollarsToCents(a);
    if (cents < 100) fail(400, `Stage ${i + 1} must be at least $1.`);
    stages.push({ title: t, cents });
  }
  if (!stages.length) fail(400, "Add at least one stage with its price.");
  const total = stages.reduce((s, x) => s + x.cents, 0);
  const days = f.days ? Math.max(1, Math.min(999, parseInt(f.days, 10) || 1)) : null;
  const start = /^\d{4}-\d{2}-\d{2}$/.test(f.start_on || "") ? f.start_on : null;
  const old = await env.DB.prepare("SELECT id FROM bids WHERE job_id = ? AND contractor_id = ?").bind(job.id, user.id).first();
  let bidId;
  if (old) {
    bidId = old.id;
    await env.DB.batch([
      env.DB.prepare("UPDATE bids SET total_cents = ?, start_on = ?, days = ?, scope = ?, excludes = ?, warranty = ?, status = 'submitted', created_at = datetime('now') WHERE id = ?").bind(total, start, days, scope, clean(f.excludes, 500), clean(f.warranty, 200), bidId),
      env.DB.prepare("DELETE FROM bid_milestones WHERE bid_id = ?").bind(bidId),
    ]);
  } else {
    const r = await env.DB.prepare("INSERT INTO bids (job_id, contractor_id, total_cents, start_on, days, scope, excludes, warranty) VALUES (?,?,?,?,?,?,?,?)").bind(job.id, user.id, total, start, days, scope, clean(f.excludes, 500), clean(f.warranty, 200)).run();
    bidId = r.meta.last_row_id;
  }
  await env.DB.batch(stages.map((s, i) => env.DB.prepare("INSERT INTO bid_milestones (bid_id, seq, title, amount_cents) VALUES (?,?,?,?)").bind(bidId, i + 1, s.title, s.cents)));
  await audit(env, user, job.id, old ? "bid_updated" : "bid_sent", money(total), req);
  return redirect(`/jobs/${job.id}#bids`);
}

export async function withdrawBid(req, env, user, jobId) {
  const job = await jobById(env, jobId);
  if (job.status !== "open") fail(400, "This job has already been awarded.");
  await env.DB.prepare("UPDATE bids SET status = 'withdrawn' WHERE job_id = ? AND contractor_id = ? AND status = 'submitted'").bind(job.id, user.id).run();
  await audit(env, user, job.id, "bid_withdrawn", null, req);
  return redirect(`/jobs/${job.id}`);
}

/** The customer picks a bid: other bids are declined, the agreement is written, the stages are set up. */
export async function award(req, env, user, jobId) {
  const job = await jobById(env, jobId);
  await mustRole(env, user, job, "customer");
  const f = await form(req);
  const bid = await env.DB.prepare("SELECT * FROM bids WHERE id = ? AND job_id = ? AND status = 'submitted'").bind(Number(f.bid) || 0, job.id).first();
  if (!bid) fail(400, "That bid isn't available any more.");
  const stages = (await env.DB.prepare("SELECT * FROM bid_milestones WHERE bid_id = ? ORDER BY seq").bind(bid.id).all()).results;
  const fees = splitFee(stages.map((s) => s.amount_cents));
  // only one award, even if the button is pressed twice
  const r = await env.DB.prepare("UPDATE jobs SET status = 'awarded', awarded_bid_id = ? WHERE id = ? AND status = 'open'").bind(bid.id, job.id).run();
  if (!r.meta.changes) fail(400, "This job was already awarded.");
  await env.DB.batch([
    env.DB.prepare("UPDATE bids SET status = 'accepted' WHERE id = ?").bind(bid.id),
    env.DB.prepare("UPDATE bids SET status = 'declined' WHERE job_id = ? AND id != ? AND status = 'submitted'").bind(job.id, bid.id),
    ...stages.map((s, i) => env.DB.prepare("INSERT INTO milestones (job_id, seq, title, amount_cents, fee_cents) VALUES (?,?,?,?,?)").bind(job.id, s.seq, s.title, s.amount_cents, fees[i])),
  ]);
  await createAgreement(env, await jobById(env, job.id));
  await audit(env, user, job.id, "awarded", `bid ${bid.id}, ${money(bid.total_cents)}`, req);
  return redirect(`/jobs/${job.id}#agreement`);
}

/** Bids as the customer compares them: price, stages, and the contractor's credibility side by side. */
export async function compareBids(env, job, bids) {
  const live = bids.filter((b) => b.status !== "withdrawn");
  if (!live.length) return html`<p class="muted">No bids yet. Vetted contractors in this trade have been told about your job. Most jobs get their first bid within two days.</p>`;
  const low = Math.min(...live.map((b) => b.total_cents));
  const cards = [];
  for (const b of live) {
    const cr = await credibility(env, b.contractor_id);
    cards.push(html`<article class="bid card stack">
      <header><h3><a href="/trades/${b.contractor_id}">${b.business}</a></h3>${b.status !== "submitted" ? tag(b.status === "accepted" ? "accepted" : "declined") : b.total_cents === low && live.length > 1 ? html`<span class="st good">Lowest price</span>` : ""}</header>
      <p class="price">${money(b.total_cents)}</p>
      <p>${badges(cr)}</p><p class="small">${statsLine(cr)}</p>
      <p>${b.scope}</p>
      ${b.excludes ? html`<p class="small"><b>Not included:</b> ${b.excludes}</p>` : ""}
      <dl class="kv small">${b.start_on ? html`<dt>Can start</dt><dd>${b.start_on}</dd>` : ""}${b.days ? html`<dt>Days on site</dt><dd>${b.days}</dd>` : ""}${b.warranty ? html`<dt>Warranty</dt><dd>${b.warranty}</dd>` : ""}</dl>
      <ol class="stagelist">${b.stages.map((s) => html`<li><span>${s.title}</span><b>${money(s.amount_cents)}</b></li>`)}</ol>
      ${job.status === "open" && b.status === "submitted" ? html`<form method="post" action="/jobs/${job.id}/award"><input type="hidden" name="bid" value="${b.id}"><button class="btn hi" type="submit" data-confirm="Choose ${b.business} for ${money(b.total_cents)}? The other bids will be declined and we'll write the agreement for you both to sign.">Choose this bid</button></form>` : ""}
    </article>`);
  }
  return html`<div class="bids">${cards}</div>`;
}

export { jobFee };
