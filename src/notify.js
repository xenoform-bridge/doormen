// Updates: every event that someone needs to act on lands in their Updates list (the count shows in the menu),
// and is emailed too once a sending service is switched on (RESEND_API_KEY + MAIL_FROM). Until then, nothing is
// emailed and the update waits in the app.
import { html, raw, page, headline } from "./html.js";
import { redirect, when, form } from "./lib.js";

// chatty: messages, new-job alerts and the like (skipped for people who chose "only what needs me").
// account: password links, always emailed.
export async function notify(env, userId, { jobId = null, text, link = null, chatty = false, account = false }) {
  if (!userId) return;
  const r = await env.DB.prepare("INSERT INTO notifications (user_id, job_id, text, link) VALUES (?,?,?,?)").bind(userId, jobId, String(text).slice(0, 400), link).run();
  const pref = (await env.DB.prepare("SELECT level FROM email_prefs WHERE user_id = ?").bind(userId).first())?.level || "all";
  const wants = account || pref === "all" || (pref === "important" && !chatty);
  if (env.RESEND_API_KEY && env.MAIL_FROM && wants) {
    const u = await env.DB.prepare("SELECT email, name FROM users WHERE id = ?").bind(userId).first();
    const site = env.SITE_URL || "";
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
        body: JSON.stringify({ from: env.MAIL_FROM, to: u.email, subject: "The Door Men: " + String(text).slice(0, 70),
          text: `Hi ${u.name.split(" ")[0]},\n\n${text}\n\n${site ? site + (link || "/updates") : "Open The Door Men to see it."}\n\nPlease reply in the app, so it stays on the job's record.\nThe Door Men, Edmonton` }),
      });
      if (res.ok) await env.DB.prepare("UPDATE notifications SET emailed_at = datetime('now') WHERE id = ?").bind(r.meta.last_row_id).run();
    } catch (e) { console.log("email failed"); }
  }
}
// The customer and the chosen contractor on a job
export async function notifyParties(env, job, text, { link, except = null, to = ["customer", "contractor"], chatty = false } = {}) {
  const ids = [];
  if (to.includes("customer")) ids.push(job.customer_id);
  if (to.includes("contractor") && job.awarded_bid_id) { const b = await env.DB.prepare("SELECT contractor_id FROM bids WHERE id = ?").bind(job.awarded_bid_id).first(); if (b) ids.push(b.contractor_id); }
  for (const id of ids) if (id !== except) await notify(env, id, { jobId: job.id, text, link: link || `/jobs/${job.id}`, chatty });
}
export async function notifyDesk(env, text, link, { chatty = false } = {}) {
  const admins = (await env.DB.prepare("SELECT id FROM users WHERE role = 'admin' AND status = 'active'").all()).results;
  for (const a of admins) await notify(env, a.id, { text, link, chatty });
}
export async function unreadCount(env, userId) {
  return (await env.DB.prepare("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND read_at IS NULL").bind(userId).first()).n;
}
const LEVELS = [["all", "Everything"], ["important", "Only what needs me"], ["none", "Nothing (I'll check here)"]];
export async function updatesPage(env, user, { saved = false } = {}) {
  const level = (await env.DB.prepare("SELECT level FROM email_prefs WHERE user_id = ?").bind(user.id).first())?.level || "all";
  const rows = (await env.DB.prepare("SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 100").bind(user.id).all()).results;
  await env.DB.prepare("UPDATE notifications SET read_at = datetime('now') WHERE user_id = ? AND read_at IS NULL").bind(user.id).run();
  user.unread = 0;
  return page({ user, title: "Updates", body: html`<p class="label">Updates</p>${headline(rows.some((r) => !r.read_at) ? "What's new" : "You're up to date")}
    <form method="post" action="/updates/email" class="chips emailpref"><span class="fine">Email me:</span>${LEVELS.map(([v, l]) => html`<label class="chip"><input type="radio" name="level" value="${v}" data-autosubmit${v === level ? raw(" checked") : ""}> ${l}</label>`)}<noscript><button class="btn sm" type="submit">Save</button></noscript>${saved ? html`<span class="fine">Saved.</span>` : ""}</form>
    <p class="fine">Password links are always emailed. Everything shows here either way.</p>
    <ul class="list updates">${rows.length ? rows.map((r) => html`<li class="${r.read_at ? "" : "new"}"><a href="${r.link || "#"}">${r.text}<br><span class="fine">${when(r.created_at)}</span></a></li>`) : html`<li class="muted">Nothing yet. When something needs you, it shows up here.</li>`}</ul>` });
}
export { redirect };

export async function emailChoice(req, env, user) {
  const f = await form(req);
  const level = ["all", "important", "none"].includes(f.level) ? f.level : "all";
  await env.DB.prepare("INSERT INTO email_prefs (user_id, level) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET level = excluded.level, updated_at = datetime('now')").bind(user.id, level).run();
  return redirect("/updates?saved=1");
}
