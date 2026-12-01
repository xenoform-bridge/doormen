// Resolution tickets. No phone calls to change a job: either side opens a ticket, Claude drafts a fair resolution
// straight away, the owner approves or edits it at the desk, and only then does it go to both sides. Both accept,
// and it becomes part of the agreement (a change order moves the price). Either declines, and it goes back to the desk.
import { fail, form, clean, audit, redirect, dollarsToCents } from "./lib.js";
import { page, html, raw, headline, money, tag, seat } from "./html.js";
import { jobById, mustRole, awardedContractor } from "./access.js";
import { saveUploads, listFiles } from "./files.js";
import { stagesOf } from "./money.js";
import { changeFee } from "./fees.js";
import { currentAgreement } from "./agreement.js";

import { notifyParties, notifyDesk } from "./notify.js";

export const KINDS = { scope_change: "Change the scope or price", delay: "A delay or schedule change", quality: "Work quality", payment: "Payment or a stage", disagreement: "Something else we disagree on" };

export async function ticketsFor(env, jobId) {
  return (await env.DB.prepare("SELECT t.*, u.name opener, u.role opener_role FROM tickets t JOIN users u ON u.id = t.opened_by WHERE t.job_id = ? ORDER BY t.id DESC").bind(jobId).all()).results;
}

export function ticketsSection(job, list, role) {
  if (!["customer", "contractor", "admin"].includes(role) || job.status === "open") return "";
  return html`<section class="card stack" id="tickets"><h2>Tickets</h2>
    ${list.length ? html`<ul class="list">${list.map((t) => html`<li><a href="/tickets/${t.id}"><b>#${t.id} ${KINDS[t.kind]}</b><br><span class="fine">${t.summary.slice(0, 90)}</span></a>${tag(["drafted", "open"].includes(t.status) || (t.status === "declined" && role !== "admin") ? (role === "admin" ? "drafted" : "with_desk") : t.status)}</li>`)}</ul>` : html`<p class="muted small">No tickets. If you need to change the scope or you disagree on something, open one. Nothing changes until both sides accept in writing.</p>`}
    ${role !== "admin" ? html`<a class="btn" href="/jobs/${job.id}/tickets/new">Open a ticket</a>` : ""}</section>`;
}

export async function newTicketPage(env, user, jobId, stageId, { error = null, vals = {} } = {}) {
  const job = await jobById(env, jobId);
  await mustRole(env, user, job, "customer", "contractor");
  const ms = await stagesOf(env, job.id);
  return page({ user, title: "Open a ticket", body: html`<section class="card narrow stack"><p class="label">${job.ref} · ${job.title}</p>${headline("Open a ticket")}
    <p class="muted">Tell us what's going on and what you'd like. The Door Men reviews it, proposes a fair resolution, and sends it to both of you. Money for a stage stays held while its ticket is open.</p>
    ${error ? html`<p class="err">${error}</p>` : ""}
    <form method="post" action="/jobs/${job.id}/tickets" enctype="multipart/form-data" class="stack">
      <label class="field">What is it about<select name="kind">${Object.entries(KINDS).map(([k, v]) => html`<option value="${k}"${k === vals.kind ? raw(" selected") : ""}>${v}</option>`)}</select></label>
      <label class="field">Which stage (if any)<select name="stage"><option value="">The whole job</option>${ms.map((m) => html`<option value="${m.id}"${String(m.id) === String(stageId) ? raw(" selected") : ""}>Stage ${m.seq}: ${m.title} (${money(m.amount_cents)})</option>`)}</select></label>
      <label class="field">What happened<textarea name="summary" required placeholder="The tile behind the toilet was cracked when we pulled the old floor. It needs subfloor repair first.">${vals.summary || ""}</textarea></label>
      <label class="field">What you'd like<textarea name="ask" placeholder="Add a stage for subfloor repair, about $650.">${vals.ask || ""}</textarea></label>
      <label class="field">Price change you're asking for, if any (use - for less)<input name="change" inputmode="decimal" placeholder="650 or -200" value="${vals.change || ""}"></label>
      <label class="field">Photos<input type="file" name="photos" accept="image/*" capture="environment" multiple data-shrink></label>
      <button class="btn hi" type="submit">Send the ticket</button>
    </form></section>` });
}


function parseChange(v) {
  const s = String(v || "").trim().replace(/[,$\s]/g, "");
  if (!s) return null;
  const neg = s.startsWith("-");
  const c = dollarsToCents(s.replace(/^[-+]/, ""));
  return neg ? -c : c;
}

export async function openTicket(req, env, user, jobId, ctx) {
  const job = await jobById(env, jobId);
  const role = await mustRole(env, user, job, "customer", "contractor");
  if (job.status === "open") fail(400, "Tickets open once a bid is chosen.");
  const fd = await req.formData();
  const kind = KINDS[fd.get("kind")] ? String(fd.get("kind")) : "disagreement";
  const stage = Number(fd.get("stage")) || null;
  const vals = { kind, summary: fd.get("summary"), ask: fd.get("ask"), change: fd.get("change") };
  // a mistake shows the form again with everything typed (photos need choosing again)
  const again = (msg) => newTicketPage(env, user, job.id, stage, { error: msg, vals });
  const summary = clean(fd.get("summary"), 2000); if (!summary) return again("Tell us what happened.");
  if (stage) { const m = await env.DB.prepare("SELECT id FROM milestones WHERE id = ? AND job_id = ?").bind(stage, job.id).first(); if (!m) return again("Pick a stage on this job."); }
  let change; try { change = parseChange(fd.get("change")); } catch (e) { return again("The price change should be a dollar amount, like 650 or -200."); }
  const r = await env.DB.prepare("INSERT INTO tickets (job_id, milestone_id, opened_by, kind, summary, ask, change_cents) VALUES (?,?,?,?,?,?,?)")
    .bind(job.id, stage, user.id, kind, summary, clean(fd.get("ask"), 1000), change).run();
  const id = r.meta.last_row_id;
  await saveUploads(env, req, fd, { user, jobId: job.id, ticketId: id, kind: "photo", max: 8 });
  if (stage) await env.DB.prepare("UPDATE milestones SET status = 'disputed' WHERE id = ? AND status IN ('funded','submitted')").bind(stage).run();
  await env.DB.prepare("INSERT INTO messages (job_id, channel, user_id, body) VALUES (?, 'all', ?, ?)").bind(job.id, user.id, `Opened ticket #${id}: ${KINDS[kind]}. The Door Men will review it and send a proposal to both sides.`).run();
  await audit(env, user, job.id, "ticket_opened", `#${id} ${kind}`, req);
  await notifyDesk(env, `New ticket #${id} on ${job.ref}: ${KINDS[kind]}. Claude is drafting a resolution for you to check.`, `/tickets/${id}`);
  await notifyParties(env, job, `The ${role} opened ticket #${id} on ${job.title}: ${KINDS[kind]}. The Door Men will send a proposal to both of you.`, { except: user.id, link: `/tickets/${id}` });
  // Claude picks it up right away; the owner still approves before anyone sees it
  const work = draft(env, id).catch((e) => console.log("draft failed", e && e.message));
  if (ctx && ctx.waitUntil) ctx.waitUntil(work); else await work;
  return redirect(`/tickets/${id}`);
}

// ---------- the draft ----------
async function ticketContext(env, t) {
  const job = await jobById(env, t.job_id);
  const a = await currentAgreement(env, job.id);
  const ms = await stagesOf(env, job.id);
  const msgs = (await env.DB.prepare("SELECT m.body, u.role, m.created_at FROM messages m JOIN users u ON u.id = m.user_id WHERE m.job_id = ? AND m.channel = 'all' ORDER BY m.id DESC LIMIT 30").bind(job.id).all()).results.reverse();
  const opener = await env.DB.prepare("SELECT role FROM users WHERE id = ?").bind(t.opened_by).first();
  return { job, a, ms, msgs, opener: opener.role };
}

export function templateDraft({ t, ms, opener }) {
  const stage = t.milestone_id ? ms.find((m) => m.id === t.milestone_id) : null;
  const other = opener === "customer" ? "contractor" : "customer";
  const lines = [
    `The ${opener} opened this ticket about ${stage ? `stage ${stage.seq} (${stage.title})` : "the job"}: ${t.summary}`,
    t.ask ? `They are asking for: ${t.ask}` : null,
    t.change_cents ? `Proposed: ${t.change_cents > 0 ? "add" : "take off"} ${money(Math.abs(t.change_cents))}${t.change_cents > 0 ? " as a change-order stage, funded before that work starts" : " from the stages not yet funded"}.` : `Proposed: no change to the price.`,
    `The ${other} is asked to accept or decline with a short reason.`,
    stage ? `The money for stage ${stage.seq} stays held until both sides accept.` : null,
  ];
  return lines.filter(Boolean).join("\n");
}

export async function claudeDraft(env, c, t) {
  const facts = [
    `Job ${c.job.ref}: ${c.job.title} (${c.job.trade}), ${c.job.kind === "business" ? "commercial" : "residential"}, in ${c.job.area}.`,
    `Agreement (excerpt):\n${(c.a ? c.a.body : "").slice(0, 3500)}`,
    `Stages: ${c.ms.map((m) => `#${m.seq} ${m.title} ${money(m.amount_cents)} [${m.status}]`).join("; ")}`,
    `Ticket opened by the ${c.opener}. Kind: ${KINDS[t.kind]}.${t.milestone_id ? ` About stage id ${t.milestone_id}.` : ""}`,
    `What happened: ${t.summary}`, t.ask ? `What they want: ${t.ask}` : "", t.change_cents ? `Price change asked: ${money(t.change_cents)}` : "",
    `Recent messages on the job (oldest first):\n${c.msgs.map((m) => `[${m.role}] ${m.body}`).join("\n")}`,
  ].filter(Boolean).join("\n\n");
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({
      model: env.CLAUDE_MODEL || "claude-sonnet-5-5", max_tokens: 900,
      system: "You draft resolutions for The Door Men, a neutral facilitator between a customer and a contractor on a construction job in Alberta. You represent neither side. Propose one fair, specific resolution both could accept, based only on the agreement, the stages and the messages. Plain, short sentences a homeowner understands. Never give legal advice; if the issue needs a lawyer, an inspector or an engineer, say so. Write the proposal as it would be sent to both sides. The last line must be exactly: PRICE_CHANGE: <dollars, negative for less, 0 for none>.",
      messages: [{ role: "user", content: facts }],
    }),
  });
  if (!r.ok) throw new Error("claude " + r.status);
  const data = await r.json();
  const text = (data.content || []).filter((b) => b.type === "text").map((b) => b.text).join("").trim();
  const m = text.match(/PRICE_CHANGE:\s*(-?)\$?([\d,]+(?:\.\d{1,2})?)\s*$/);
  const cents = m ? (m[1] ? -1 : 1) * Math.round(parseFloat(m[2].replace(/,/g, "")) * 100) : null;
  return { text: text.replace(/\n?PRICE_CHANGE:.*$/, "").trim(), cents };
}

export async function draft(env, id) {
  const t = await env.DB.prepare("SELECT * FROM tickets WHERE id = ?").bind(id).first();
  if (!t || !["open", "declined", "drafted"].includes(t.status)) return;
  const c = await ticketContext(env, t);
  let text, cents = t.change_cents, by = "template";
  if (env.ANTHROPIC_API_KEY) {
    try { const d = await claudeDraft(env, c, t); text = d.text; if (d.cents != null) cents = d.cents; by = "claude"; }
    catch (e) { console.log("claude draft failed", e.message); }
  }
  if (!text) text = templateDraft({ t, ms: c.ms, opener: c.opener });
  await env.DB.prepare("UPDATE tickets SET draft = ?, draft_by = ?, resolution_cents = ?, status = 'drafted' WHERE id = ?").bind(text, by, cents || 0, id).run();
}

// ---------- ticket page (both sides and the desk) ----------
export async function ticketPage(env, user, id) {
  const t = await env.DB.prepare("SELECT * FROM tickets WHERE id = ?").bind(Number(id) || 0).first();
  if (!t) fail(404, "We couldn't find that ticket.");
  const job = await jobById(env, t.job_id);
  const role = await mustRole(env, user, job, "customer", "contractor", "admin");
  const answers = (await env.DB.prepare("SELECT * FROM ticket_answers WHERE ticket_id = ?").bind(t.id).all()).results;
  const photos = await listFiles(env, job.id, "AND ticket_id = ?", t.id);
  const opener = await env.DB.prepare("SELECT name, role FROM users WHERE id = ?").bind(t.opened_by).first();
  const mine = answers.find((a) => a.party === role);
  return page({ user, title: `Ticket #${t.id}`, body: html`<p class="small"><a href="/jobs/${job.id}#tickets">← ${job.ref} · ${job.title}</a></p>
    <p class="label">Ticket #${t.id} · ${KINDS[t.kind]}</p>${headline(t.status === "agreed" ? "Agreed" : t.status === "sent" ? "Waiting for both answers" : t.status === "declined" ? "Declined, back with The Door Men" : "With The Door Men")}
    <div class="grid2"><section class="card stack"><h2>What was raised</h2><p>${seat(opener.role)} <b>${opener.name}</b></p><p>${t.summary}</p>${t.ask ? html`<p><b>Asking for:</b> ${t.ask}</p>` : ""}${t.change_cents ? html`<p><b>Price change asked:</b> ${money(t.change_cents)}</p>` : ""}
      ${photos.length ? html`<div class="thumbs">${photos.map((f) => html`<a href="/files/${f.id}" target="_blank"><img src="/files/${f.id}" alt="" loading="lazy"></a>`)}</div>` : ""}</section>
    <section class="card stack">
      ${role === "admin" && ["open", "drafted", "declined"].includes(t.status) ? html`<h2>Approve the resolution</h2>
        <p class="fine">${t.draft_by === "claude" ? "Drafted by Claude from the agreement, the stages and the messages. Edit anything before you send it." : t.draft ? "Starter draft (Claude isn't connected yet). Edit before sending." : "No draft yet."}</p>
        <form method="post" action="/tickets/${t.id}/send" class="stack"><label class="field">Resolution sent to both sides<textarea name="resolution" rows="10" required>${t.resolution && t.status === "declined" ? t.resolution : t.draft || ""}</textarea></label>
          <label class="field">Price change in this resolution (dollars, - for less, 0 for none)<input name="cents" inputmode="decimal" value="${((t.resolution_cents || 0) / 100).toFixed(2).replace(/\.00$/, "")}"></label>
          <button class="btn hi" type="submit">Approve and send to both sides</button></form>
        <form method="post" action="/tickets/${t.id}/redraft"><button class="btn sm ghost" type="submit">Ask Claude for a new draft</button></form>` : t.status === "open" || t.status === "drafted" ? html`<h2>Proposal</h2><p class="muted">The Door Men is reviewing this. You'll both get the same proposal here.</p>` : html`<h2>Proposal</h2><p class="pre">${t.resolution}</p>${t.resolution_cents ? html`<p><b>Price change:</b> ${money(t.resolution_cents)}</p>` : ""}
        <p>${["customer", "contractor"].map((p) => { const a = answers.find((x) => x.party === p); return html`<span class="sig ${a && a.answer === "accept" ? "ok" : ""}">${p === "customer" ? "Customer" : "Contractor"}: ${a ? (a.answer === "accept" ? "accepted" : "declined") + (a.note ? ` (${a.note})` : "") : "waiting"}</span> `; })}</p>
        ${t.status === "sent" && (role === "customer" || role === "contractor") && !mine ? html`<form method="post" action="/tickets/${t.id}/answer" class="stack"><label class="field">Note (optional)<input name="note"></label><div class="chips"><button class="btn hi" name="answer" value="accept" type="submit">Accept</button><button class="btn" name="answer" value="decline" type="submit">Decline</button></div><p class="fine">Accepting makes this part of your agreement.</p></form>` : ""}`}
    </section></div>` });
}

export async function redraft(req, env, user, id) {
  if (user.role !== "admin") fail(403, "Only The Door Men can do that.");
  await env.DB.prepare("UPDATE tickets SET status = 'open' WHERE id = ? AND status IN ('drafted','declined','open')").bind(Number(id)).run();
  await draft(env, Number(id));
  return redirect(`/tickets/${id}`);
}

export async function sendResolution(req, env, user, id) {
  if (user.role !== "admin") fail(403, "Only The Door Men can do that.");
  const t = await env.DB.prepare("SELECT * FROM tickets WHERE id = ?").bind(Number(id) || 0).first();
  if (!t || !["open", "drafted", "declined"].includes(t.status)) fail(400, "This ticket isn't waiting for approval.");
  const f = await form(req);
  const text = clean(f.resolution, 4000); if (!text) fail(400, "Write the resolution first.");
  const cents = parseChange(f.cents) || 0;
  await env.DB.batch([
    env.DB.prepare("DELETE FROM ticket_answers WHERE ticket_id = ?").bind(t.id),
    env.DB.prepare("UPDATE tickets SET status = 'sent', resolution = ?, resolution_cents = ?, approved_by = ?, sent_at = datetime('now') WHERE id = ?").bind(text, cents, user.id, t.id),
    env.DB.prepare("INSERT INTO messages (job_id, channel, user_id, body) VALUES (?, 'all', ?, ?)").bind(t.job_id, user.id, `The Door Men sent a proposal on ticket #${t.id}. Please read it and accept or decline.`),
  ]);
  await audit(env, user, t.job_id, "resolution_sent", `#${t.id}`, req);
  await notifyParties(env, await jobById(env, t.job_id), `The Door Men sent a proposal on ticket #${t.id}. Read it and accept or decline.`, { link: `/tickets/${t.id}` });
  return redirect(`/tickets/${t.id}`);
}

export async function answer(req, env, user, id) {
  const t = await env.DB.prepare("SELECT * FROM tickets WHERE id = ?").bind(Number(id) || 0).first();
  if (!t) fail(404, "Not found.");
  const job = await jobById(env, t.job_id);
  const role = await mustRole(env, user, job, "customer", "contractor");
  if (t.status !== "sent") fail(400, "This proposal isn't waiting for answers.");
  const f = await form(req);
  const ans = f.answer === "accept" ? "accept" : "decline";
  await env.DB.prepare("INSERT OR IGNORE INTO ticket_answers (ticket_id, party, answer, note, user_id) VALUES (?,?,?,?,?)").bind(t.id, role, ans, clean(f.note, 300), user.id).run();
  await audit(env, user, job.id, "ticket_" + ans, `#${t.id}`, req);
  const answers = (await env.DB.prepare("SELECT * FROM ticket_answers WHERE ticket_id = ?").bind(t.id).all()).results;
  if (answers.some((a) => a.answer === "decline")) {
    await env.DB.prepare("UPDATE tickets SET status = 'declined' WHERE id = ? AND status = 'sent'").bind(t.id).run();
    await notifyDesk(env, `The ${role} declined the proposal on ticket #${t.id} (${job.ref}).`, `/tickets/${t.id}`);
  } else if (answers.length === 2) {
    const r = await env.DB.prepare("UPDATE tickets SET status = 'agreed' WHERE id = ? AND status = 'sent'").bind(t.id).run();
    if (r.meta.changes) {
      await applyResolution(env, t, job);
      await notifyParties(env, job, `Both sides accepted ticket #${t.id}. It's now part of the agreement.`, { link: `/tickets/${t.id}` });
    }
  }
  return redirect(`/tickets/${t.id}`);
}

/** Both sides agreed: move the price, and let a held stage carry on. */
export async function applyResolution(env, t, job) {
  const ms = await stagesOf(env, job.id);
  const total = ms.reduce((s, m) => s + m.amount_cents, 0);
  const delta = t.resolution_cents || 0;
  if (delta > 0) {
    const seq = Math.max(...ms.map((m) => m.seq)) + 1;
    await env.DB.prepare("INSERT INTO milestones (job_id, seq, title, amount_cents, fee_cents, change_ticket_id) VALUES (?,?,?,?,?,?)").bind(job.id, seq, `Change order (ticket #${t.id})`, delta, changeFee(total, delta), t.id).run();
    if (job.status === "complete") await env.DB.prepare("UPDATE jobs SET status = 'active' WHERE id = ?").bind(job.id).run();
  } else if (delta < 0) {
    let left = -delta;
    for (const m of ms.filter((x) => x.status === "pending").sort((a, b) => b.seq - a.seq)) {
      if (!left) break;
      const cut = Math.min(left, m.amount_cents - 100);
      if (cut <= 0) continue;
      const newAmt = m.amount_cents - cut;
      await env.DB.prepare("UPDATE milestones SET amount_cents = ?, fee_cents = MAX(0, fee_cents - ?) WHERE id = ?").bind(newAmt, Math.round((m.fee_cents * cut) / m.amount_cents), m.id).run();
      left -= cut;
    }
    if (left) await env.DB.prepare("INSERT INTO messages (job_id, channel, user_id, body) VALUES (?, 'customer', ?, ?)").bind(job.id, t.approved_by, `${money(left)} of the agreed reduction is already funded. The Door Men will refund it to you.`).run();
  }
  if (t.milestone_id) await env.DB.prepare("UPDATE milestones SET status = CASE WHEN submitted_at IS NOT NULL THEN 'submitted' ELSE 'funded' END WHERE id = ? AND status = 'disputed'").bind(t.milestone_id).run();
  await env.DB.prepare("INSERT INTO messages (job_id, channel, user_id, body) VALUES (?, 'all', ?, ?)").bind(job.id, t.approved_by, `Both sides accepted ticket #${t.id}. It is now part of the agreement${delta ? `, and the price changed by ${money(delta)}` : ""}.`).run();
}

// ---------- the desk's ticket list ----------
export async function deskTickets(env, user) {
  const rows = (await env.DB.prepare("SELECT t.*, j.ref, j.title FROM tickets t JOIN jobs j ON j.id = t.job_id ORDER BY CASE t.status WHEN 'drafted' THEN 0 WHEN 'open' THEN 0 WHEN 'declined' THEN 1 WHEN 'sent' THEN 2 ELSE 3 END, t.id DESC LIMIT 200").all()).results;
  const waiting = rows.filter((t) => ["open", "drafted", "declined"].includes(t.status));
  return page({ user, title: "Tickets", body: html`<p class="label">Approval desk</p>${headline(waiting.length ? `${waiting.length} waiting for you` : "Nothing waiting")}
    <p class="muted">Claude drafts a resolution as soon as a ticket comes in. Nothing goes to the customer or the contractor until you approve it here.</p>
    <ul class="list">${rows.map((t) => html`<li><a href="/tickets/${t.id}"><b>#${t.id} · ${t.ref} ${t.title}</b><br><span class="fine">${KINDS[t.kind]}: ${t.summary.slice(0, 100)}</span></a>${tag(["open", "drafted"].includes(t.status) ? "drafted" : t.status)}</li>`)}</ul>` });
}
