// Before a job is awarded: questions from bidders (answered for every bidder to see, never saying who asked),
// and the customer's own controls: change the job, give it more time, or cancel it.
import { fail, form, clean, audit, redirect } from "./lib.js";
import { page, html, raw, headline } from "./html.js";
import { TRADES } from "./auth.js";
import { jobById, mustRole } from "./access.js";
import { notify } from "./notify.js";
import { biddingClosed } from "./bids.js";

const bidderIds = async (env, jobId) => (await env.DB.prepare("SELECT contractor_id id FROM bids WHERE job_id = ? AND status = 'submitted' UNION SELECT contractor_id FROM job_questions WHERE job_id = ?").bind(jobId, jobId).all()).results.map((r) => r.id);

// ---------- questions ----------
export async function questionsSection(env, job, role) {
  if (!["bidder", "customer", "admin"].includes(role)) return "";
  const qs = (await env.DB.prepare("SELECT * FROM job_questions WHERE job_id = ? ORDER BY id").bind(job.id).all()).results;
  if (!qs.length && (role !== "bidder" || job.status !== "open")) return "";
  return html`<section class="card stack qa" id="questions">
    <h2>Questions</h2>
    ${role === "bidder" ? html`<p class="muted small">Ask the customer before you bid. Every bidder sees the answers. Nobody sees who asked.</p>` : role === "customer" ? html`<p class="muted small">Your answers show to every bidder, so everyone prices the same job.</p>` : ""}
    ${qs.length ? html`<ul class="list">${qs.map((q) => html`<li><div><b>Q:</b> ${q.body}<br>${q.answer ? html`<b>A:</b> ${q.answer}` : role === "customer" ? html`<form method="post" action="/questions/${q.id}/answer" class="sendbox"><input name="answer" required placeholder="Your answer"><button class="btn sm solid" type="submit">Answer</button></form>` : html`<span class="fine">Waiting for the customer's answer.</span>`}</div></li>`)}</ul>` : ""}
    ${role === "bidder" && job.status === "open" ? html`<form method="post" action="/jobs/${job.id}/questions" class="sendbox"><input name="body" required maxlength="500" placeholder="e.g. Is there a shut-off valve for the shower?"><button class="btn sm solid" type="submit">Ask</button></form>` : ""}
  </section>`;
}

export async function ask(req, env, user, jobId) {
  const job = await jobById(env, jobId);
  await mustRole(env, user, job, "bidder");
  if (job.status !== "open") fail(400, "This job isn't taking bids any more.");
  const f = await form(req);
  const body = clean(f.body, 500); if (!body) fail(400, "Write your question first.");
  await env.DB.prepare("INSERT INTO job_questions (job_id, contractor_id, body) VALUES (?,?,?)").bind(job.id, user.id, body).run();
  await audit(env, user, job.id, "question", null, req);
  await notify(env, job.customer_id, { jobId: job.id, text: `A contractor asked about ${job.title}: "${body.slice(0, 120)}"`, link: `/jobs/${job.id}#questions` });
  return redirect(`/jobs/${job.id}#questions`);
}

export async function answerQuestion(req, env, user, id) {
  const q = await env.DB.prepare("SELECT * FROM job_questions WHERE id = ?").bind(Number(id) || 0).first();
  if (!q) fail(404, "We couldn't find that question.");
  const job = await jobById(env, q.job_id);
  await mustRole(env, user, job, "customer");
  const f = await form(req);
  const a = clean(f.answer, 1000); if (!a) fail(400, "Write your answer first.");
  await env.DB.prepare("UPDATE job_questions SET answer = ?, answered_at = datetime('now') WHERE id = ?").bind(a, q.id).run();
  await audit(env, user, job.id, "question_answered", String(q.id), req);
  for (const cid of await bidderIds(env, job.id)) await notify(env, cid, { jobId: job.id, text: `The customer answered a question on ${job.title}.`, link: `/jobs/${job.id}#questions` });
  return redirect(`/jobs/${job.id}#questions`);
}

// ---------- the customer's controls ----------
export function manageSection(job, role, nbids) {
  if (role !== "customer" || job.status !== "open") return "";
  const closed = biddingClosed(job);
  return html`<section class="card stack" id="manage">
    ${closed ? html`<div class="notice">${nbids ? "Bidding has closed. Choose a bid below, or give it more time." : "Bidding closed with no bids yet. Give it another week, or change the job so it reaches more trades."}</div>` : ""}
    <div class="chips"><a class="btn sm" href="/jobs/${job.id}/edit">Change the job</a>
      <form method="post" action="/jobs/${job.id}/extend" class="inline"><button class="btn sm ghost" type="submit">Give it 7 more days</button></form>
      <form method="post" action="/jobs/${job.id}/cancel" class="inline"><button class="btn sm ghost" type="submit" data-confirm="Cancel this job? Bidders are told it's no longer available.">Cancel the job</button></form></div>
    <p class="fine">Bids close ${String(job.bids_close_at || "").slice(0, 10)}.</p>
  </section>`;
}

export async function editPage(env, user, id, { error = null, vals = null } = {}) {
  const job = await jobById(env, id);
  await mustRole(env, user, job, "customer");
  if (job.status !== "open") fail(400, "The job can change only while it's taking bids. After that, open a ticket.");
  const v = vals || job;
  return page({ user, title: "Change the job", body: html`<section class="card narrow stack"><p class="label">${job.ref}</p>${headline("Change the job")}
    ${error ? html`<p class="err">${error}</p>` : ""}
    <form method="post" action="/jobs/${job.id}/edit" class="stack">
      <label class="field">Short title<input name="title" required maxlength="100" value="${v.title || ""}"></label>
      <label class="field">Kind of work<select name="trade">${TRADES.map((t) => html`<option${t === v.trade ? raw(" selected") : ""}>${t}</option>`)}</select></label>
      <label class="field">Describe it<textarea name="description" required>${v.description || ""}</textarea></label>
      <div class="two"><label class="field">Neighbourhood or town (bidders see this)<input name="area" required value="${v.area || ""}"></label><label class="field">Street address (only the contractor you pick sees it)<input name="address" value="${v.address || ""}"></label></div>
      <p class="fine">Anyone who already bid is told the job changed, so they can update their price.</p>
      <button class="btn hi" type="submit">Save changes</button> <a class="btn ghost" href="/jobs/${job.id}">Back</a>
    </form></section>` });
}

export async function saveEdit(req, env, user, id) {
  const job = await jobById(env, id);
  await mustRole(env, user, job, "customer");
  const f = await form(req);
  const title = clean(f.title, 100), desc = clean(f.description, 4000), area = clean(f.area, 100);
  if (!title || !desc || !area) return editPage(env, user, id, { error: "Add a title, a description and the neighbourhood.", vals: f });
  const r = await env.DB.prepare("UPDATE jobs SET title = ?, trade = ?, description = ?, area = ?, address = ? WHERE id = ? AND status = 'open'")
    .bind(title, TRADES.includes(f.trade) ? f.trade : job.trade, desc, area, clean(f.address, 200), job.id).run();
  if (!r.meta.changes) fail(400, "The job can change only while it's taking bids.");
  await audit(env, user, job.id, "job_edited", null, req);
  for (const cid of await bidderIds(env, job.id)) await notify(env, cid, { jobId: job.id, text: `The customer changed ${title}. Check your bid still fits.`, link: `/jobs/${job.id}` });
  return redirect(`/jobs/${job.id}`);
}

export async function extend(req, env, user, id) {
  const job = await jobById(env, id);
  await mustRole(env, user, job, "customer");
  await env.DB.prepare("UPDATE jobs SET bids_close_at = datetime(MAX(COALESCE(bids_close_at, datetime('now')), datetime('now')), '+7 days') WHERE id = ? AND status = 'open'").bind(job.id).run();
  await audit(env, user, job.id, "bids_extended", null, req);
  return redirect(`/jobs/${job.id}`);
}

export async function cancel(req, env, user, id) {
  const job = await jobById(env, id);
  await mustRole(env, user, job, "customer");
  const told = await bidderIds(env, job.id);
  const r = await env.DB.prepare("UPDATE jobs SET status = 'cancelled' WHERE id = ? AND status = 'open'").bind(job.id).run();
  if (!r.meta.changes) fail(400, "Only a job that's still taking bids can be cancelled here. After that, open a ticket.");
  await env.DB.prepare("UPDATE bids SET status = 'declined' WHERE job_id = ? AND status = 'submitted'").bind(job.id).run();
  await audit(env, user, job.id, "job_cancelled", null, req);
  for (const cid of told) await notify(env, cid, { jobId: job.id, text: `${job.title} was cancelled by the customer. Thanks for your interest.`, link: "/work" });
  return redirect("/my");
}
