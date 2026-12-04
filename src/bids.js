// Bids: a contractor prices the scope in milestones; the customer compares and picks one.
import { fail, form, clean, audit, redirect, dollarsToCents, day } from "./lib.js";
import { html, money, tag } from "./html.js";
import { jobFee, splitFee, feeText, MAX_MILESTONE_DAYS } from "./fees.js";
import { jobById, mustRole } from "./access.js";
import { credibility, badges, statsLine } from "./contractors.js";
import { createAgreement } from "./agreement.js";
import { notify } from "./notify.js";

const STAGE_HINTS = ["e.g. Deposit and materials", "e.g. Main work", "e.g. Finish and walkthrough"];
/** True once the job's bidding window has passed. */
export const biddingClosed = (job) => !!job.bids_close_at && job.bids_close_at.replace("T", " ") < new Date().toISOString().replace("T", " ").slice(0, 19);

export { MAX_STAGES } from "./schedule.js";
import { MAX_STAGES, scheduleFromBid } from "./schedule.js";

export async function bidsFor(env, jobId) {
  const bids = (await env.DB.prepare("SELECT b.*, c.business, u.name FROM bids b JOIN contractors c ON c.user_id = b.contractor_id JOIN users u ON u.id = b.contractor_id WHERE b.job_id = ? ORDER BY b.status = 'withdrawn', b.total_cents").bind(jobId).all()).results;
  for (const b of bids) b.stages = (await env.DB.prepare("SELECT bm.*, d.days FROM bid_milestones bm LEFT JOIN bid_stage_days d ON d.bid_id = bm.bid_id AND d.seq = bm.seq WHERE bm.bid_id = ? ORDER BY bm.seq").bind(b.id).all()).results;
  return bids;
}

/** The bid form. `draft` holds what the contractor typed when a send didn't go through, so nothing is lost. */
export function bidForm(job, mine, { error = null, draft = null } = {}) {
  let st = mine ? mine.stages.map((s) => ({ title: s.title, amt: (s.amount_cents / 100).toFixed(2).replace(/\.00$/, ""), days: s.days || "" })) : [];
  if (draft) { st = []; for (let i = 0; i < MAX_STAGES; i++) if (draft["t" + i] || draft["a" + i] || draft["d" + i]) st.push({ title: draft["t" + i] || "", amt: draft["a" + i] || "", days: draft["d" + i] || "" }); mine = { ...(mine || {}), ...draft }; }
  const rows = [...st, ...Array.from({ length: Math.max(1, 3 - st.length) }, () => null)];
  return html`<form method="post" action="/jobs/${job.id}/bid" class="card stack" data-bidform>
    <h2>${mine && mine.id ? "Change your bid" : "Your bid"}</h2>
    ${error ? html`<p class="err">${error}</p>` : ""}
    <label class="field">What's included<textarea name="scope" required placeholder="Remove old tub surround, waterproof, tile to ceiling with customer's tile, new valve trim, haul away debris.">${mine?.scope || ""}</textarea></label>
    <label class="field">Not included<input name="excludes" value="${mine?.excludes || ""}" placeholder="Tile purchase, permit fees, drywall outside the tub area"></label>
    <div class="two"><label class="field">Can start<input name="start_on" type="date" value="${mine?.start_on || ""}"></label><label class="field">Days on site<input name="days" inputmode="numeric" value="${mine?.days || ""}"></label></div>
    <label class="field">Warranty you give<input name="warranty" value="${mine?.warranty || ""}" placeholder="1 year on workmanship"></label>
    <fieldset class="field"><legend>Stages: what each costs and how many days it takes (the customer funds one stage at a time)</legend>
      <div class="stages">${rows.map((s, i) => html`<div class="stage"><span class="n">${i + 1}</span><input name="t${i}" placeholder="${STAGE_HINTS[i] || "Stage " + (i + 1)}" value="${s?.title || ""}" aria-label="Stage ${i + 1} name"><input name="a${i}" inputmode="decimal" placeholder="$" value="${s?.amt || ""}" data-amt aria-label="Stage ${i + 1} amount"><input name="d${i}" inputmode="numeric" placeholder="Days" value="${s?.days || ""}" aria-label="Stage ${i + 1} days"></div>`)}</div>
      <button class="btn sm ghost" type="button" data-morestages>Add a stage</button>
    </fieldset>
    <p class="calc">Bid total <b data-total>$0</b> · Door Men fee <b data-fee>$0</b> · You receive <b data-net>$0</b></p>
    <p class="fine">${feeText()} Add as many stages as you like, each ${MAX_MILESTONE_DAYS} days or less: money is held for one stage at a time. Your start date and each stage's days set the dates in the agreement, and the customer can propose changes before you both sign. Prices include GST if you charge it.</p>
    <button class="btn hi" type="submit">${mine && mine.id ? "Update my bid" : "Send my bid"}</button>
  </form>`;
}

export async function submitBid(req, env, user, jobId) {
  const job = await jobById(env, jobId);
  await mustRole(env, user, job, "bidder");
  if (job.status !== "open" || biddingClosed(job)) fail(400, "This job isn't taking bids any more.");
  const c = await env.DB.prepare("SELECT status FROM contractors WHERE user_id = ?").bind(user.id).first();
  if (!c || c.status !== "approved") fail(403, "Our office vets every contractor before they can bid. We'll email you when you're approved.");
  const f = await form(req);
  try { return await saveBid(req, env, user, job, f); }
  catch (e) { if (e.status === 400) e.draft = f; throw e; }
}

async function saveBid(req, env, user, job, f) {
  const scope = clean(f.scope, 3000); if (!scope) fail(400, "Describe what's included.");
  const stages = [];
  for (let i = 0; i < MAX_STAGES; i++) {
    const t = clean(f["t" + i], 120), a = String(f["a" + i] || "").trim().replace(/,/g, "");
    if (!t && !a) continue;
    if (!t || !a) fail(400, `Stage ${i + 1} needs both a name and an amount.`);
    const cents = dollarsToCents(a);
    if (cents < 100) fail(400, `Stage ${i + 1} must be at least $1.`);
    const d = String(f["d" + i] || "").trim();
    const sd = d ? parseInt(d, 10) : null;
    if (d && !(sd >= 1 && sd <= MAX_MILESTONE_DAYS)) fail(400, `Stage ${i + 1}'s days must be a number from 1 to ${MAX_MILESTONE_DAYS}.`);
    stages.push({ title: t, cents, days: sd });
  }
  if (!stages.length) fail(400, "Add at least one stage with its price.");
  const total = stages.reduce((s, x) => s + x.cents, 0);
  const days = f.days ? Math.max(1, Math.min(999, parseInt(f.days, 10) || 1)) : stages.every((s) => s.days) ? stages.reduce((t, s) => t + s.days, 0) : null;
  const start = /^\d{4}-\d{2}-\d{2}$/.test(f.start_on || "") ? f.start_on : null;
  const old = await env.DB.prepare("SELECT id FROM bids WHERE job_id = ? AND contractor_id = ?").bind(job.id, user.id).first();
  let bidId;
  if (old) {
    bidId = old.id;
    await env.DB.batch([
      env.DB.prepare("UPDATE bids SET total_cents = ?, start_on = ?, days = ?, scope = ?, excludes = ?, warranty = ?, status = 'submitted', created_at = datetime('now') WHERE id = ?").bind(total, start, days, scope, clean(f.excludes, 500), clean(f.warranty, 200), bidId),
      env.DB.prepare("DELETE FROM bid_milestones WHERE bid_id = ?").bind(bidId),
      env.DB.prepare("DELETE FROM bid_stage_days WHERE bid_id = ?").bind(bidId),
    ]);
  } else {
    const r = await env.DB.prepare("INSERT INTO bids (job_id, contractor_id, total_cents, start_on, days, scope, excludes, warranty) VALUES (?,?,?,?,?,?,?,?)").bind(job.id, user.id, total, start, days, scope, clean(f.excludes, 500), clean(f.warranty, 200)).run();
    bidId = r.meta.last_row_id;
  }
  await env.DB.batch([
    ...stages.map((s, i) => env.DB.prepare("INSERT INTO bid_milestones (bid_id, seq, title, amount_cents) VALUES (?,?,?,?)").bind(bidId, i + 1, s.title, s.cents)),
    ...stages.filter((s) => s.days).map((s) => env.DB.prepare("INSERT INTO bid_stage_days (bid_id, seq, days) VALUES (?,?,?)").bind(bidId, stages.indexOf(s) + 1, s.days)),
  ]);
  await audit(env, user, job.id, old ? "bid_updated" : "bid_sent", money(total), req);
  await notify(env, job.customer_id, { jobId: job.id, text: `${old ? "A bid was updated" : "New bid"} on ${job.title}: ${money(total)}. Compare the bids side by side.`, link: `/jobs/${job.id}#bids` });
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
  const losers = (await env.DB.prepare("SELECT contractor_id FROM bids WHERE job_id = ? AND id != ? AND status = 'submitted'").bind(job.id, bid.id).all()).results;
  await env.DB.batch([
    env.DB.prepare("UPDATE bids SET status = 'accepted' WHERE id = ?").bind(bid.id),
    env.DB.prepare("UPDATE bids SET status = 'declined' WHERE job_id = ? AND id != ? AND status = 'submitted'").bind(job.id, bid.id),
    ...stages.map((s, i) => env.DB.prepare("INSERT INTO milestones (job_id, seq, title, amount_cents, fee_cents) VALUES (?,?,?,?,?)").bind(job.id, s.seq, s.title, s.amount_cents, fees[i])),
  ]);
  await scheduleFromBid(env, job, bid);
  await createAgreement(env, await jobById(env, job.id));
  await audit(env, user, job.id, "awarded", `bid ${bid.id}, ${money(bid.total_cents)}`, req);
  await notify(env, bid.contractor_id, { jobId: job.id, text: `You won ${job.title} (${money(bid.total_cents)}). Read the agreement and sign it.`, link: `/jobs/${job.id}#agreement` });
  for (const l of losers) await notify(env, l.contractor_id, { jobId: job.id, text: `The customer chose another bid for ${job.title}. Thanks for bidding.`, link: "/work" });
  return redirect(`/jobs/${job.id}#agreement`);
}

/** Bids as the customer compares them: price, stages, and the contractor's credibility side by side. */
export async function compareBids(env, job, bids) {
  const live = bids.filter((b) => b.status !== "withdrawn");
  if (!live.length) return html`<p class="muted">No bids yet. Vetted contractors in this trade can see your job. Most jobs get their first bid within two days.</p>`;
  const low = Math.min(...live.map((b) => b.total_cents));
  const cards = [];
  const crs = {};
  for (const b of live) crs[b.id] = await credibility(env, b.contractor_id);
  const table = live.length > 1 ? html`<div class="cmpwrap"><table class="cmp"><thead><tr><th>Contractor</th><th>Price</th><th>Start</th><th>Days</th><th>Warranty</th><th>Reviews</th><th>Checks</th></tr></thead><tbody>
    ${live.map((b) => { const cr = crs[b.id]; return html`<tr><td><a href="#bid-${b.id}">${b.business}</a></td><td><b>${money(b.total_cents)}</b></td><td>${b.start_on ? day(b.start_on) : "–"}</td><td>${b.days || "–"}</td><td>${b.warranty || "–"}</td><td>${cr.stars ? `★ ${cr.stars} (${cr.reviews})` : "New here"}</td><td>${cr.verified ? "Verified" : "Not yet"}</td></tr>`; })}
  </tbody></table></div>` : "";
  for (const b of live) {
    const cr = crs[b.id];
    cards.push(html`<article class="bid card stack" id="bid-${b.id}">
      <header><h3><a href="/trades/${b.contractor_id}">${b.business}</a></h3>${b.status !== "submitted" ? tag(b.status === "accepted" ? "accepted" : "declined") : b.total_cents === low && live.length > 1 ? html`<span class="st good">Lowest price</span>` : ""}</header>
      <p class="price">${money(b.total_cents)}</p>
      <p>${badges(cr)}</p><p class="small">${statsLine(cr)}</p>
      <p>${b.scope}</p>
      ${b.excludes ? html`<p class="small"><b>Not included:</b> ${b.excludes}</p>` : ""}
      <dl class="kv small">${b.start_on ? html`<dt>Can start</dt><dd>${day(b.start_on)}</dd>` : ""}${b.days ? html`<dt>Days on site</dt><dd>${b.days}</dd>` : ""}${b.warranty ? html`<dt>Warranty</dt><dd>${b.warranty}</dd>` : ""}</dl>
      <ol class="stagelist">${b.stages.map((s) => html`<li><span>${s.title}</span><b>${money(s.amount_cents)}</b></li>`)}</ol>
      ${job.status === "open" && b.status === "submitted" ? html`<form method="post" action="/jobs/${job.id}/award"><input type="hidden" name="bid" value="${b.id}"><button class="btn hi" type="submit" data-confirm="Choose ${b.business} for ${money(b.total_cents)}? The other bids will be declined and we'll write the agreement for you both to sign.">Choose this bid</button></form>` : ""}
    </article>`);
  }
  return html`${table}<div class="bids">${cards}</div>`;
}

export { jobFee };
