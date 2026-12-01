// Scheduled stages (Roxanne, 2026-12-01): every stage has a date the customer funds it by and a date the contractor
// has it done by. The contractor's bid proposes the stages and days; choosing the bid accepts them. Before signing,
// either side can propose a change to the stages, amounts and dates, as many stages as they want, and it takes effect
// only when the other side accepts it. The agreed schedule is written into the agreement. The daily run flags any
// stage that is late (not funded or not done by its date) to both sides and the desk.
import { fail, form, clean, audit, redirect, dollarsToCents, day } from "./lib.js";
import { html, money, raw } from "./html.js";
import { splitFee, MAX_MILESTONE_DAYS } from "./fees.js";
import { jobById, mustRole } from "./access.js";
import { notify, notifyParties, notifyDesk } from "./notify.js";

export const MAX_STAGES = 100;          // "as many as they want"; this only stops a broken form from flooding the page
export const LEAD_DAYS = 7;             // a bid with no start date starts this many days after it's chosen
const TZ = "America/Edmonton";

/** Today's date in Edmonton, YYYY-MM-DD. */
export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const addDays = (d, n) => { const t = new Date(d + "T12:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const daysBetween = (a, b) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 86400000);
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || "") && !isNaN(Date.parse(v + "T12:00:00Z"));

/** Dates from a start date and each stage's days: stage 1 is funded by the start, each next stage when the one before is due. */
export function datesFrom(start, days) {
  let at = start;
  return days.map((d) => { const fund_by = at; const due_on = addDays(at, Math.max(1, d)); at = due_on; return { fund_by, due_on }; });
}

/** The days a bid plans for each stage; a stage with none gets an even share of the bid's days (or 7). */
export async function bidDays(env, bid, n) {
  const rows = (await env.DB.prepare("SELECT seq, days FROM bid_stage_days WHERE bid_id = ?").bind(bid.id).all()).results;
  const even = bid.days ? Math.max(1, Math.ceil(bid.days / n)) : 7;
  return Array.from({ length: n }, (_, i) => rows.find((r) => r.seq === i + 1)?.days || even);
}

/** After a bid is chosen: write the dates for each stage from the bid. */
export async function scheduleFromBid(env, job, bid) {
  const ms = (await env.DB.prepare("SELECT id, seq FROM milestones WHERE job_id = ? ORDER BY seq").bind(job.id).all()).results;
  const start = isDate(bid.start_on) && bid.start_on >= today() ? bid.start_on : addDays(today(), LEAD_DAYS);
  const dates = datesFrom(start, await bidDays(env, bid, ms.length));
  await env.DB.batch(ms.map((m, i) => env.DB.prepare("INSERT OR REPLACE INTO stage_schedule (milestone_id, fund_by, due_on) VALUES (?,?,?)").bind(m.id, dates[i].fund_by, dates[i].due_on)));
}

export async function pendingProposal(env, jobId) {
  const p = await env.DB.prepare("SELECT * FROM schedule_proposals WHERE job_id = ? AND status = 'proposed' ORDER BY id DESC LIMIT 1").bind(jobId).first();
  if (p) p.stages = JSON.parse(p.body);
  return p;
}

/** Read the stage rows of a schedule form: t (name), a (amount), f (fund by), u (done by), numbered 0, 1, 2... */
export function readRows(f) {
  const rows = [];
  for (let i = 0; i < MAX_STAGES; i++) {
    const t = clean(f["t" + i], 120), a = String(f["a" + i] || "").trim().replace(/[,$]/g, ""), fb = f["f" + i], du = f["u" + i];
    if (!t && !a && !fb && !du) continue;
    const n = rows.length + 1;
    if (!t || !a) fail(400, `Stage ${n} needs both a name and an amount.`);
    if (!isDate(fb) || !isDate(du)) fail(400, `Stage ${n} needs a fund-by date and a done-by date.`);
    const cents = dollarsToCents(a);
    if (cents < 100) fail(400, `Stage ${n} must be at least $1.`);
    rows.push({ title: t, amount_cents: cents, fund_by: fb, due_on: du });
  }
  return rows;
}

/** The rules every schedule follows. Total is the price both sides agreed in the bid. */
export function checkRows(rows, total) {
  if (!rows.length) fail(400, "Add at least one stage.");
  const sum = rows.reduce((s, r) => s + r.amount_cents, 0);
  if (sum !== total) fail(400, `The stages add up to ${money(sum)}, but the price is ${money(total)}. Change the amounts so they add up to the price.`);
  rows.forEach((r, i) => {
    if (r.fund_by < today()) fail(400, `Stage ${i + 1}'s fund-by date has already passed.`);
    if (r.due_on <= r.fund_by) fail(400, `Stage ${i + 1} must be done after the date it's funded.`);
    if (daysBetween(r.fund_by, r.due_on) > MAX_MILESTONE_DAYS) fail(400, `Stage ${i + 1} is longer than ${MAX_MILESTONE_DAYS} days. Split it into smaller stages so less money is held at once.`);
    if (i && r.fund_by < rows[i - 1].fund_by) fail(400, `Stage ${i + 1} is funded before stage ${i}. Put the stages in order.`);
  });
}

export async function propose(req, env, user, jobId) {
  const job = await jobById(env, jobId);
  const role = await mustRole(env, user, job, "customer", "contractor");
  if (job.status !== "awarded") fail(400, "The schedule is set once both sides have signed. Use a change ticket to change it now.");
  const f = await form(req);
  try {
    const bid = await env.DB.prepare("SELECT total_cents FROM bids WHERE id = ?").bind(job.awarded_bid_id).first();
    const rows = readRows(f);
    checkRows(rows, bid.total_cents);
    await env.DB.prepare("UPDATE schedule_proposals SET status = 'replaced', decided_at = datetime('now') WHERE job_id = ? AND status = 'proposed'").bind(job.id).run();
    await env.DB.prepare("INSERT INTO schedule_proposals (job_id, proposed_by, user_id, body, note) VALUES (?,?,?,?,?)").bind(job.id, role, user.id, JSON.stringify(rows), clean(f.note, 500)).run();
    await audit(env, user, job.id, "schedule_proposed", `${rows.length} stages`, req);
    await notifyParties(env, job, `The ${role} proposed a change to the stages and dates for ${job.title}. Accept it or propose your own.`, { except: user.id, link: `/jobs/${job.id}#schedule` });
    return redirect(`/jobs/${job.id}#schedule`);
  } catch (e) { if (e.status === 400) e.scheduleDraft = f; throw e; }
}

/** The other side accepts: the stages are rewritten (nothing is funded yet), and a new agreement is issued to sign. */
export async function accept(req, env, user, jobId, createAgreement) {
  const job = await jobById(env, jobId);
  const role = await mustRole(env, user, job, "customer", "contractor");
  if (job.status !== "awarded") fail(400, "This schedule can't be changed now.");
  const p = await pendingProposal(env, job.id);
  if (!p) fail(400, "There's no change waiting.");
  if (p.proposed_by === role) fail(400, "The other side needs to accept your change.");
  const busy = await env.DB.prepare("SELECT COUNT(*) n FROM milestones WHERE job_id = ? AND status != 'pending'").bind(job.id).first();
  if (busy.n) fail(400, "A stage has already been funded, so the schedule can only change by a change ticket.");
  const r = await env.DB.prepare("UPDATE schedule_proposals SET status = 'accepted', decided_at = datetime('now') WHERE id = ? AND status = 'proposed'").bind(p.id).run();
  if (!r.meta.changes) return redirect(`/jobs/${job.id}#schedule`);
  const fees = splitFee(p.stages.map((s) => s.amount_cents));
  const old = (await env.DB.prepare("SELECT id FROM milestones WHERE job_id = ?").bind(job.id).all()).results;
  // nothing is funded and nothing is signed against these rows yet, so they are replaced with the agreed stages
  await env.DB.batch([
    ...old.map((m) => env.DB.prepare("DELETE FROM stage_schedule WHERE milestone_id = ?").bind(m.id)),
    env.DB.prepare("DELETE FROM milestones WHERE job_id = ? AND status = 'pending'").bind(job.id),
  ]);
  for (const [i, s] of p.stages.entries()) {
    const m = await env.DB.prepare("INSERT INTO milestones (job_id, seq, title, amount_cents, fee_cents) VALUES (?,?,?,?,?)").bind(job.id, i + 1, s.title, s.amount_cents, fees[i]).run();
    await env.DB.prepare("INSERT INTO stage_schedule (milestone_id, fund_by, due_on) VALUES (?,?,?)").bind(m.meta.last_row_id, s.fund_by, s.due_on).run();
  }
  await createAgreement(env, job);
  await audit(env, user, job.id, "schedule_accepted", `${p.stages.length} stages`, req);
  await env.DB.prepare("INSERT INTO messages (job_id, channel, user_id, body) VALUES (?, 'all', ?, ?)").bind(job.id, user.id, `Both sides agreed the schedule: ${p.stages.length} stage${p.stages.length === 1 ? "" : "s"}. The agreement was updated, so please read it and sign.`).run();
  await notifyParties(env, job, `The ${role} accepted the new schedule for ${job.title}. The agreement was updated: please read it and sign.`, { except: user.id, link: `/jobs/${job.id}#agreement` });
  return redirect(`/jobs/${job.id}#agreement`);
}

export async function decline(req, env, user, jobId) {
  const job = await jobById(env, jobId);
  const role = await mustRole(env, user, job, "customer", "contractor");
  const p = await pendingProposal(env, job.id);
  if (!p) return redirect(`/jobs/${job.id}#schedule`);
  await env.DB.prepare("UPDATE schedule_proposals SET status = 'declined', decided_at = datetime('now') WHERE id = ? AND status = 'proposed'").bind(p.id).run();
  await audit(env, user, job.id, "schedule_declined", null, req);
  await notifyParties(env, job, `The ${role} kept the current schedule for ${job.title} instead of your change.`, { except: user.id, link: `/jobs/${job.id}#schedule` });
  return redirect(`/jobs/${job.id}#schedule`);
}

/** A stage is late when it isn't funded by its fund-by date (while it's next) or isn't done by its done-by date. */
export function lateness(m, ms, jobStatus) {
  if (!m.due_on) return null;
  const t = today();
  if (["funded", "disputed"].includes(m.status) && m.due_on < t) return { kind: "done", days: daysBetween(m.due_on, t) };
  const next = ms.find((x) => x.status === "pending" && ms.filter((y) => y.seq < x.seq).every((y) => ["released", "approved", "refunded"].includes(y.status)));
  if (jobStatus === "active" && next && next.id === m.id && m.fund_by < t) return { kind: "fund", days: daysBetween(m.fund_by, t) };
  return null;
}
export const lateWords = (l) => l.kind === "done" ? `Late: due ${l.days} day${l.days === 1 ? "" : "s"} ago` : `Funding late by ${l.days} day${l.days === 1 ? "" : "s"}`;

/** Before signing: the agreed stages and dates, a change waiting for an answer, and a form to propose a change. */
export function scheduleSection(job, ms, role, p, { error = null, draft = null } = {}) {
  if (job.status !== "awarded" || !ms.length) return "";
  const can = role === "customer" || role === "contractor";
  const other = role === "customer" ? "contractor" : "customer";
  const table = (rows) => html`<ol class="schedlist">${rows.map((s, i) => html`<li><span class="n">${i + 1}</span><span class="t"><b>${s.title}</b><br><span class="fine">Fund by ${day(s.fund_by)} · done by ${day(s.due_on)}</span></span><b>${money(s.amount_cents)}</b></li>`)}</ol>`;
  const src = draft ? null : p && p.proposed_by === role ? p.stages : ms;
  const rows = draft
    ? Array.from({ length: MAX_STAGES }, (_, i) => draft["t" + i] || draft["a" + i] || draft["f" + i] || draft["u" + i] ? { title: draft["t" + i] || "", amt: draft["a" + i] || "", fund_by: draft["f" + i] || "", due_on: draft["u" + i] || "" } : null).filter(Boolean)
    : src.map((s) => ({ title: s.title, amt: (s.amount_cents / 100).toFixed(2).replace(/\.00$/, ""), fund_by: s.fund_by || "", due_on: s.due_on || "" }));
  const blanks = 2;
  return html`<section class="card stack" id="schedule">
    <h2>Stages and dates</h2>
    <p>The customer funds each stage by its <b>fund-by</b> date. The contractor has it done by its <b>done-by</b> date, and the money is paid out when the stage is approved. Both of you agree on this before you sign. If a stage runs late, both of you and The Door Men are told.</p>
    ${table(ms)}
    ${p ? html`<div class="notice stack"><p><b>${p.proposed_by === role ? `Your change is waiting for the ${other}.` : `The ${p.proposed_by} proposed a change.`}</b>${p.note ? html` "${p.note}"` : ""}</p>${table(p.stages)}
      ${can && p.proposed_by !== role ? html`<div class="chips"><form method="post" action="/jobs/${job.id}/schedule/accept"><button class="btn hi" type="submit">Accept the new schedule</button></form><form method="post" action="/jobs/${job.id}/schedule/decline"><button class="btn ghost" type="submit">Keep the current one</button></form></div><p class="fine">Or change it below and send it back.</p>` : ""}
      ${p.proposed_by === role ? html`<p class="fine">The agreement can't be signed until the ${other} accepts or keeps the current schedule.</p>` : ""}</div>` : ""}
    ${can ? html`<details${error ? raw(" open") : ""}><summary class="btn sm ghost">Propose a change to the stages or dates</summary>
      <form method="post" action="/jobs/${job.id}/schedule" class="stack" data-schedform>
        ${error ? html`<p class="err">${error}</p>` : ""}
        <p class="fine">Add as many stages as you need. The amounts must add up to the price, ${money(ms.reduce((s, m) => s + m.amount_cents, 0))}. Keep each stage to ${MAX_MILESTONE_DAYS} days or less, so less money is held at once.</p>
        <div class="srows">${[...rows, ...Array.from({ length: blanks }, () => ({ title: "", amt: "", fund_by: "", due_on: "" }))].map((s, i) => html`<div class="srow"><span class="n">${i + 1}</span>
          <label class="field">Stage<input name="t${i}" value="${s.title}" placeholder="e.g. Framing"></label>
          <label class="field">Amount<input name="a${i}" value="${s.amt}" inputmode="decimal" placeholder="$"></label>
          <label class="field">Fund by<input name="f${i}" type="date" value="${s.fund_by}"></label>
          <label class="field">Done by<input name="u${i}" type="date" value="${s.due_on}"></label></div>`)}</div>
        <button class="btn sm ghost" type="button" data-addrow>Add a stage</button>
        <label class="field">Note to the ${other} (optional)<input name="note" maxlength="500" placeholder="Can we split the tiling into two stages?"></label>
        <button class="btn solid" type="submit">Send to the ${other}</button>
      </form></details>` : ""}
  </section>`;
}

/** Daily: tell both sides and the desk, once per stage, when a stage is late. */
export async function dailySchedule(env) {
  const jobs = (await env.DB.prepare("SELECT * FROM jobs WHERE status = 'active'").all()).results;
  let flagged = 0;
  for (const job of jobs) {
    const ms = (await env.DB.prepare("SELECT m.*, s.fund_by, s.due_on FROM milestones m LEFT JOIN stage_schedule s ON s.milestone_id = m.id WHERE m.job_id = ? ORDER BY m.seq").bind(job.id).all()).results;
    for (const m of ms) {
      const l = lateness(m, ms, job.status);
      if (!l) continue;
      const r = await env.DB.prepare("INSERT OR IGNORE INTO stage_reminders (milestone_id, kind) VALUES (?, ?)").bind(m.id, "late-" + l.kind).run();
      if (!r.meta.changes) continue;
      flagged++;
      const text = l.kind === "done"
        ? `Stage ${m.seq} (${m.title}) on ${job.title} was due ${day(m.due_on)} and isn't marked done yet. The money stays held. If the date needs to move, agree it in a change ticket.`
        : `Stage ${m.seq} (${m.title}) on ${job.title} was to be funded by ${day(m.fund_by)}. The contractor shouldn't start it until it's funded.`;
      await notifyParties(env, job, text, { link: `/jobs/${job.id}#money` });
      await notifyDesk(env, `${job.ref}: ${text}`, `/jobs/${job.id}#money`);
    }
  }
  return { flagged };
}

/** For the desk: every late stage on an active job. */
export async function lateStages(env) {
  const rows = (await env.DB.prepare("SELECT m.*, s.fund_by, s.due_on, j.ref, j.title job_title, j.id jid, j.status job_status FROM milestones m JOIN stage_schedule s ON s.milestone_id = m.id JOIN jobs j ON j.id = m.job_id WHERE j.status = 'active' ORDER BY j.id, m.seq").all()).results;
  const out = [];
  for (const m of rows) { const l = lateness(m, rows.filter((x) => x.jid === m.jid), m.job_status); if (l) out.push({ ...m, late: l }); }
  return out;
}

