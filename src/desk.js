// The Door Men's own desk: what needs a decision today, vetting trades, and the numbers.
import { fail, form, audit, redirect, day } from "./lib.js";
import { page, html, headline, money, tag } from "./html.js";
import { DOCS, credibility, badges, contractorRow } from "./contractors.js";
import { notify } from "./notify.js";
import { makeResetLink } from "./auth.js";
import { lateStages, lateWords } from "./schedule.js";

export async function desk(env, user) {
  const q = async (sql, ...b) => (await env.DB.prepare(sql).bind(...b).all()).results;
  const one = async (sql, ...b) => env.DB.prepare(sql).bind(...b).first();
  const tickets = await q("SELECT t.id, t.kind, t.summary, t.status, j.ref, j.title FROM tickets t JOIN jobs j ON j.id = t.job_id WHERE t.status IN ('open','drafted','declined') ORDER BY t.id");
  const applied = await q("SELECT u.id, u.name, c.business, c.trades, u.created_at FROM users u JOIN contractors c ON c.user_id = u.id WHERE c.status = 'applied' ORDER BY u.id");
  const docs = await one("SELECT COUNT(*) n FROM contractor_docs WHERE status = 'pending'");
  const held = await one("SELECT COALESCE(SUM(amount_cents),0) s, COUNT(*) n FROM milestones WHERE status IN ('funded','submitted','approved','disputed')");
  const stuck = await q("SELECT m.*, j.ref, j.title, j.id jid FROM milestones m JOIN jobs j ON j.id = m.job_id WHERE (m.status = 'submitted' AND m.submitted_at < datetime('now','-3 days')) OR (m.status = 'approved') OR (m.status = 'funded' AND m.funded_at < datetime('now','-30 days')) ORDER BY m.id");
  const nobids = await q("SELECT j.* FROM jobs j WHERE j.status = 'open' AND j.created_at < datetime('now','-2 days') AND NOT EXISTS (SELECT 1 FROM bids b WHERE b.job_id = j.id AND b.status != 'withdrawn') ORDER BY j.id");
  const recent = await q("SELECT * FROM jobs ORDER BY id DESC LIMIT 12");
  const late = await lateStages(env);
  return page({ user, title: "Desk", body: html`<p class="label">The Door Men · desk</p>${headline("What needs you today")}
    <div class="desk"><a href="/desk/tickets"><b>${tickets.length}</b><span>Tickets to approve</span></a><a href="/desk/trades"><b>${applied.length}</b><span>Trades to vet</span></a><a href="/desk/trades"><b>${docs.n}</b><span>Checks to verify</span></a><div><b>${money(held.s)}</b><span>Held in ${held.n} stage${held.n === 1 ? "" : "s"}</span></div><a href="#late"><b>${late.length}</b><span>Late stage${late.length === 1 ? "" : "s"}</span></a></div>
    <div class="grid2">
      <section class="card stack"><h2>Tickets</h2>${tickets.length ? html`<ul class="list">${tickets.map((t) => html`<li><a href="/tickets/${t.id}"><b>#${t.id} ${t.ref}</b> ${t.title}<br><span class="fine">${t.summary.slice(0, 90)}</span></a>${tag(t.status === "declined" ? "declined" : "drafted")}</li>`)}</ul>` : html`<p class="muted">None waiting.</p>`}</section>
      <section class="card stack" id="late"><h2>Late stages</h2>${late.length ? html`<ul class="list">${late.map((m) => html`<li><a href="/jobs/${m.jid}#money"><b>${m.ref}</b> stage ${m.seq}: ${m.title}<br><span class="fine">${lateWords(m.late)} (${m.late.kind === "done" ? "done by " + day(m.due_on) : "fund by " + day(m.fund_by)}). Call both sides and log it.</span></a><b>${money(m.amount_cents)}</b></li>`)}</ul>` : html`<p class="muted">Every stage is on schedule.</p>`}</section>
      <section class="card stack"><h2>Money to watch</h2>${stuck.length ? html`<ul class="list">${stuck.map((m) => html`<li><a href="/jobs/${m.jid}#money"><b>${m.ref}</b> stage ${m.seq}: ${m.title}<br><span class="fine">${m.status === "approved" ? "Approved but not paid out: contractor hasn't connected payouts" : m.status === "submitted" ? "Customer hasn't answered in 3+ days" : "Held over 30 days: check the lien holdback question"}</span></a><b>${money(m.amount_cents)}</b></li>`)}</ul>` : html`<p class="muted">Nothing stuck.</p>`}</section>
      <section class="card stack"><h2>Jobs with no bids after 2 days</h2>${nobids.length ? html`<ul class="list">${nobids.map((j) => html`<li><a href="/jobs/${j.id}">${j.ref} · ${j.title}<br><span class="fine">${j.trade}, ${j.area}</span></a></li>`)}</ul>` : html`<p class="muted">Every open job has a bid.</p>`}</section>
      <section class="card stack" id="reset"><h2>Someone can't sign in?</h2><p class="fine">Make a one-hour link to choose a new password. It goes to their Updates (and email once it's on). You can also read it to them.</p>
        <form method="post" action="/desk/reset" class="sendbox"><input name="email" type="email" required placeholder="Their email"><button class="btn sm solid" type="submit">Make a link</button></form></section>
      <section class="card stack"><h2>Latest jobs</h2><ul class="list">${recent.map((j) => html`<li><a href="/jobs/${j.id}">${j.ref} · ${j.title}<br><span class="fine">${j.trade}, ${j.area}</span></a>${tag(j.status)}</li>`)}</ul></section>
    </div>` });
}

export async function trades(env, user) {
  const rows = (await env.DB.prepare("SELECT u.id, u.name, u.email, u.phone, u.created_at, c.* FROM users u JOIN contractors c ON c.user_id = u.id ORDER BY c.status = 'applied' DESC, u.id DESC").all()).results;
  const docs = (await env.DB.prepare("SELECT * FROM contractor_docs ORDER BY status = 'pending' DESC, id DESC").all()).results;
  const out = [];
  for (const c of rows) {
    const cr = await credibility(env, c.id);
    const mine = docs.filter((d) => d.contractor_id === c.id);
    out.push(html`<section class="card stack"><header class="between"><div><b>${c.business}</b> · ${c.name}<br><span class="fine">${c.trades.split(",").join(", ")} · ${c.areas} · ${c.email}${c.phone ? " · " + c.phone : ""}</span></div>${tag(c.status === "approved" ? "approved_trade" : c.status, c.status)}</header>
      <p>${badges(cr)}</p>
      <ul class="docs">${mine.map((d) => html`<li><span><b>${DOCS[d.kind].name}</b> ${d.detail || ""}${d.expires_on ? html` · to ${day(d.expires_on)}` : ""}${d.file_id ? html` · <a href="/files/${d.file_id}" target="_blank">file</a>` : ""}</span><span>${d.status === "pending" ? html`<form method="post" action="/desk/docs/${d.id}" class="inline"><button class="btn sm solid" name="v" value="verified">Verified</button> <button class="btn sm ghost" name="v" value="rejected">Reject</button></form>` : tag(d.status === "verified" ? "approved" : d.status, d.status)}</span></li>`)}</ul>
      <form method="post" action="/desk/trades/${c.id}" class="chips">${c.status !== "approved" ? html`<button class="btn sm hi" name="status" value="approved"${cr.verified ? "" : html` data-confirm="ID, insurance and WCB aren't all verified yet. Approve anyway?"`}>Approve to bid</button>` : html`<button class="btn sm ghost" name="status" value="paused">Pause</button>`}</form>
    </section>`);
  }
  return page({ user, title: "Trades", body: html`<p class="label">Vetting</p>${headline("Trades")}<p class="muted">Approve a trade once their ID, insurance and WCB are verified. Each verified check shows as a badge on their bids.</p>${out}` });
}

export async function setDoc(req, env, user, id) {
  const f = await form(req);
  const v = f.v === "verified" ? "verified" : "rejected";
  await env.DB.prepare("UPDATE contractor_docs SET status = ?, checked_by = ?, checked_at = datetime('now') WHERE id = ?").bind(v, user.id, Number(id)).run();
  await audit(env, user, null, "doc_" + v, String(id), req);
  const d = await env.DB.prepare("SELECT contractor_id, kind FROM contractor_docs WHERE id = ?").bind(Number(id)).first();
  if (d) await notify(env, d.contractor_id, { text: v === "verified" ? `We verified your ${DOCS[d.kind].name.toLowerCase()}.` : `We couldn't verify your ${DOCS[d.kind].name.toLowerCase()}. Please send it again, clear and current.`, link: "/profile" });
  return redirect("/desk/trades");
}
export async function setTrade(req, env, user, id) {
  const f = await form(req);
  const s = f.status === "approved" ? "approved" : "paused";
  await env.DB.prepare("UPDATE contractors SET status = ?, approved_at = CASE WHEN ? = 'approved' THEN datetime('now') ELSE approved_at END WHERE user_id = ?").bind(s, s, Number(id)).run();
  await audit(env, user, null, "trade_" + s, String(id), req);
  await notify(env, Number(id), { text: s === "approved" ? "You're approved. Jobs in your trades are open for your bids now." : "Your account is paused for now. Call our office at 587-487-8518 if you have questions.", link: s === "approved" ? "/work" : "/profile" });
  return redirect("/desk/trades");
}

// Reports: this week, month and year against the one before, with arrows
export function periods(now = new Date()) {
  const d = (x) => x.toISOString().slice(0, 19).replace("T", " ");
  const day = 864e5;
  const startW = new Date(now - 7 * day), startPW = new Date(now - 14 * day);
  const startM = new Date(now - 30 * day), startPM = new Date(now - 60 * day);
  const startY = new Date(now - 365 * day), startPY = new Date(now - 730 * day);
  return [["Last 7 days", d(startW), d(now), d(startPW), d(startW)], ["Last 30 days", d(startM), d(now), d(startPM), d(startM)], ["Last 12 months", d(startY), d(now), d(startPY), d(startY)]];
}
export const change = (now, before) => before ? Math.round(((now - before) * 100) / before) : now ? null : 0;

export async function reports(env, user) {
  const blocks = [];
  for (const [label, a, b, pa, pb] of periods()) {
    const m = async (sql) => [(await env.DB.prepare(sql).bind(a, b).first()).v || 0, (await env.DB.prepare(sql).bind(pa, pb).first()).v || 0];
    const rows = [
      ["Jobs posted", await m("SELECT COUNT(*) v FROM jobs WHERE created_at >= ? AND created_at < ?"), false],
      ["Bids sent", await m("SELECT COUNT(*) v FROM bids WHERE created_at >= ? AND created_at < ?"), false],
      ["Money funded", await m("SELECT SUM(amount_cents) v FROM milestones WHERE funded_at >= ? AND funded_at < ?"), true],
      ["Paid to contractors", await m("SELECT SUM(amount_cents) v FROM milestones WHERE released_at >= ? AND released_at < ?"), true],
      ["Door Men fees earned", await m("SELECT SUM(fee_cents) v FROM milestones WHERE released_at >= ? AND released_at < ?"), true],
      ["Tickets opened", await m("SELECT COUNT(*) v FROM tickets WHERE created_at >= ? AND created_at < ?"), false],
    ];
    blocks.push(html`<section class="card stack"><h2>${label}</h2><ul class="list">${rows.map(([n, [v, p], isMoney]) => { const c = change(v, p); return html`<li><span>${n}</span><span><b>${isMoney ? money(v) : v}</b> <span class="chg ${c > 0 ? "up" : c < 0 ? "down" : ""}">${c == null ? "new" : c > 0 ? `▲ ${c}%` : c < 0 ? `▼ ${-c}%` : "="}</span></span></li>`; })}</ul></section>`);
  }
  return page({ user, title: "Reports", body: html`<p class="label">Numbers</p>${headline("Reports")}<p class="muted">Each period against the one just before it.</p><div class="grid3">${blocks}</div>` });
}

// A one-hour password link for someone who calls in (the office reads or texts it to them)
export async function resetFor(req, env, user) {
  const f = await form(req);
  const u = await env.DB.prepare("SELECT id, name, email FROM users WHERE email = ?").bind(String(f.email || "").trim().toLowerCase()).first();
  if (!u) fail(404, "No account with that email.");
  const link = await makeResetLink(env, req, u.id);
  await notify(env, u.id, { text: "Choose a new password with this link. It works for one hour.", link: new URL(link).pathname, account: true });
  await audit(env, user, null, "reset_link", String(u.id), req);
  return page({ user, title: "Password link", body: html`<section class="card narrow stack">${headline("Link for " + u.name)}<p>It works once, for one hour.</p><p><input readonly value="${link}" class="copy"></p><p><a class="btn" href="/desk">Back to the desk</a></p></section>` });
}
