// The loop on each job (XENOloop): one thread for customer, contractor and The Door Men, plus a private line from
// each side to The Door Men, and the directory of who to talk to. Messages here are the record of the job.
import { fail, form, clean, audit, redirect, when } from "./lib.js";
import { html, raw, seat, seatKey } from "./html.js";
import { jobById, mustRole } from "./access.js";
import { notifyParties, notifyDesk } from "./notify.js";

export const CONTACT_ROLES = ["Project manager", "Site lead", "Plumber", "Electrician", "HVAC", "Permits", "Engineer", "Inspector", "Tile supplier", "Building supply", "Cabinet maker", "Painter", "Disposal", "Other"];

const channelsFor = (role) => role === "admin" ? ["all", "customer", "contractor"] : role === "customer" ? ["all", "customer"] : role === "contractor" ? ["all", "contractor"] : [];
const chName = (c, role) => c === "all" ? "Everyone" : role === "admin" ? (c === "customer" ? "Customer line" : "Contractor line") : "You and The Door Men";
const CH_SEATS = { all: ["customer", "contractor", "admin"], customer: ["customer", "admin"], contractor: ["contractor", "admin"] };

export async function loopSection(env, job, role, user, ch = "all") {
  const chans = channelsFor(role);
  if (!chans.length) return "";
  if (!chans.includes(ch)) ch = "all";
  const msgs = (await env.DB.prepare("SELECT m.*, u.role, u.name FROM messages m JOIN users u ON u.id = m.user_id WHERE m.job_id = ? AND m.channel = ? ORDER BY m.id DESC LIMIT 200").bind(job.id, ch).all()).results.reverse();
  const contacts = (await env.DB.prepare("SELECT * FROM job_contacts WHERE job_id = ? ORDER BY CASE role WHEN 'Project manager' THEN 0 ELSE 1 END, id").bind(job.id).all()).results;
  const canEdit = role === "contractor" || role === "admin" || role === "customer";
  return html`<section class="card stack" id="contacts">
    <h2>Who to talk to</h2>
    <p class="muted small">Every person on this job and what they handle. For anything about the scope, price or schedule, write in the loop below so there's a record.</p>
    ${contacts.length ? html`<ul class="people">${contacts.map((c) => html`<li><span class="seat" style="background:#6F6A5F">${c.role[0]}</span><span><b>${c.role}</b><br>${c.name}${c.company ? html`, ${c.company}` : ""}</span><span class="acts">${c.phone ? html`<a class="btn sm ghost" href="tel:${c.phone.replace(/[^0-9+]/g, "")}">Call</a>` : ""}${c.email ? html`<a class="btn sm" href="mailto:${c.email}">Email</a>` : ""}</span></li>`)}</ul>` : html`<p class="fine">No contacts yet. The contractor adds their project manager and each trade or supplier on the job.</p>`}
    ${canEdit && job.status !== "open" ? html`<details><summary class="btn sm ghost">Add a contact</summary><form method="post" action="/jobs/${job.id}/contacts" class="stack" style="margin-top:10px">
      <div class="two"><label class="field">Role<select name="role">${CONTACT_ROLES.map((r) => html`<option>${r}</option>`)}</select></label><label class="field">Name<input name="name" required></label></div>
      <div class="two"><label class="field">Company<input name="company"></label><label class="field">Phone<input name="phone" type="tel"></label></div>
      <label class="field">Email<input name="email" type="email"></label><button class="btn sm solid" type="submit">Add</button></form></details>` : ""}
  </section>
  <section class="card stack" id="loop">
    <h2>The loop</h2>
    <nav class="tabs small">${chans.map((c) => html`<a href="/jobs/${job.id}?ch=${c}#loop"${c === ch ? raw(' aria-current="page"') : ""}>${chName(c, role)}</a>`)}</nav>
    ${seatKey(CH_SEATS[ch])}
    <div class="thread" data-autoscroll>${msgs.length ? msgs.map((m) => html`<div class="msg ${m.user_id === user.id ? "me" : ""}">${seat(m.role)}<div><p>${m.body}</p><small>${m.name} · ${when(m.created_at)}</small></div></div>`) : html`<p class="muted small">Nothing here yet.</p>`}</div>
    <form method="post" action="/jobs/${job.id}/messages" class="sendbox"><input type="hidden" name="ch" value="${ch}"><textarea name="body" required placeholder="Write a message" rows="2"></textarea><button class="btn solid" type="submit">Send</button></form>
    <p class="fine">Scope or price changes don't happen in chat. <a href="/jobs/${job.id}/tickets/new">Open a ticket</a> and The Door Men will put it to both sides in writing.</p>
  </section>`;
}

export async function postMessage(req, env, user, jobId) {
  const job = await jobById(env, jobId);
  const role = await mustRole(env, user, job, "customer", "contractor", "admin");
  const f = await form(req);
  const ch = channelsFor(role).includes(f.ch) ? f.ch : "all";
  const body = clean(f.body, 2000); if (!body) fail(400, "Write a message first.");
  await env.DB.prepare("INSERT INTO messages (job_id, channel, user_id, body) VALUES (?,?,?,?)").bind(job.id, ch, user.id, body).run();
  // Like the XenoBridge chats: the other side hears about it (Updates, and email once it's on), and replies in the loop
  const who = role === "admin" ? "The Door Men" : role === "customer" ? "The customer" : "The contractor";
  const text = `${who} wrote on ${job.title}: ${body.length > 140 ? body.slice(0, 137) + "..." : body}`;
  const link = `/jobs/${job.id}?ch=${ch}#loop`;
  if (ch === "all") await notifyParties(env, job, text, { except: user.id, link, chatty: true });
  else if (role === "admin") await notifyParties(env, job, text, { to: [ch], link, chatty: true });
  if (role !== "admin" && ch !== "all") await notifyDesk(env, text, link, { chatty: true });
  return redirect(`/jobs/${job.id}?ch=${ch}#loop`);
}

export async function addContact(req, env, user, jobId) {
  const job = await jobById(env, jobId);
  await mustRole(env, user, job, "customer", "contractor", "admin");
  const f = await form(req);
  const name = clean(f.name, 100); if (!name) fail(400, "Add a name.");
  const role = CONTACT_ROLES.includes(f.role) ? f.role : "Other";
  await env.DB.prepare("INSERT INTO job_contacts (job_id, role, name, company, phone, email, added_by) VALUES (?,?,?,?,?,?,?)").bind(job.id, role, name, clean(f.company, 100), clean(f.phone, 40), clean(f.email, 200), user.id).run();
  await audit(env, user, job.id, "contact_added", role, req);
  return redirect(`/jobs/${job.id}#contacts`);
}
