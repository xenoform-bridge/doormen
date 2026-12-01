// Contractor profiles and the credibility each one earns: documents we checked, plus how their jobs went.
import { fail, form, clean, audit, redirect, day } from "./lib.js";
import { page, html, headline, tag } from "./html.js";
import { saveUploads } from "./files.js";
import { TRADES } from "./auth.js";
import { stripe, stripeOn } from "./stripe.js";
import { releaseWaiting } from "./money.js";

export const DOCS = {
  id: { name: "ID checked", ask: "Government photo ID (we check it and don't keep a copy on the profile)", needs: true },
  insurance: { name: "Liability insurance", ask: "Certificate of insurance: insurer, policy number, expiry", needs: true, expires: true },
  wcb: { name: "WCB clearance", ask: "WCB Alberta clearance letter (or your exemption)", needs: true, expires: true },
  licence: { name: "City business licence", ask: "Edmonton business licence number", expires: true },
  trade_ticket: { name: "Trade certificate", ask: "Journeyperson or Red Seal certificate (plumbing, electrical, gas, HVAC)" },
  background: { name: "Background check", ask: "A recent police information check" },
  reference: { name: "References", ask: "Two past customers we can call: name and phone" },
};

const today = () => new Date().toISOString().slice(0, 10);

/** Everything a customer sees about a contractor before choosing them. */
export async function credibility(env, uid) {
  const docs = (await env.DB.prepare("SELECT kind, status, expires_on FROM contractor_docs WHERE contractor_id = ? ORDER BY id").bind(uid).all()).results;
  const good = new Set(docs.filter((d) => d.status === "verified" && (!d.expires_on || d.expires_on >= today())).map((d) => d.kind));
  const expired = new Set(docs.filter((d) => d.status === "verified" && d.expires_on && d.expires_on < today()).map((d) => d.kind));
  const rv = await env.DB.prepare("SELECT COUNT(*) n, AVG(stars) avg, SUM(CASE WHEN on_time = 1 THEN 1 ELSE 0 END) ontime, SUM(CASE WHEN on_time IS NOT NULL THEN 1 ELSE 0 END) asked FROM reviews WHERE to_user = ? AND from_party = 'customer'").bind(uid).first();
  const done = await env.DB.prepare("SELECT COUNT(*) n FROM jobs j JOIN bids b ON b.id = j.awarded_bid_id WHERE b.contractor_id = ? AND j.status IN ('complete','closed')").bind(uid).first();
  const disputes = await env.DB.prepare("SELECT COUNT(*) n FROM tickets t JOIN jobs j ON j.id = t.job_id JOIN bids b ON b.id = j.awarded_bid_id WHERE b.contractor_id = ? AND t.kind IN ('disagreement','quality','payment')").bind(uid).first();
  const verified = ["id", "insurance", "wcb"].every((k) => good.has(k));
  const c = await env.DB.prepare("SELECT years FROM contractors WHERE user_id = ?").bind(uid).first();
  return {
    years: c ? c.years : null,
    verified, good: [...good], expired: [...expired],
    reviews: rv.n || 0, stars: rv.n ? Math.round(rv.avg * 10) / 10 : null,
    onTime: rv.asked ? Math.round((100 * rv.ontime) / rv.asked) : null,
    jobsDone: done.n || 0, disputes: disputes.n || 0,
  };
}

export function badges(cr) {
  return html`<span class="badges">
    ${cr.verified ? html`<span class="badge good">Door Men verified</span>` : html`<span class="badge">Not fully verified yet</span>`}
    ${!cr.reviews && !cr.jobsDone ? html`<span class="badge new">New here</span>` : ""}
    ${cr.good.filter((k) => !["id"].includes(k)).map((k) => html`<span class="badge">${DOCS[k].name}</span>`)}
    ${cr.expired.map((k) => html`<span class="badge warn">${DOCS[k].name} expired</span>`)}
  </span>`;
}
export function statsLine(cr) {
  return html`<span class="statsline">${cr.years ? `${cr.years} year${cr.years === 1 ? "" : "s"} in business · ` : ""}${cr.stars ? html`<b>★ ${cr.stars}</b> (${cr.reviews} review${cr.reviews === 1 ? "" : "s"})` : "No reviews here yet"} · ${cr.jobsDone} job${cr.jobsDone === 1 ? "" : "s"} done here${cr.onTime != null ? html` · ${cr.onTime}% on time` : ""}${cr.disputes ? html` · ${cr.disputes} ticket${cr.disputes === 1 ? "" : "s"}` : ""}</span>`;
}

export async function contractorRow(env, uid) {
  return env.DB.prepare("SELECT u.id, u.name, u.email, u.phone, c.* FROM users u JOIN contractors c ON c.user_id = u.id WHERE u.id = ?").bind(uid).first();
}

// ---------- the contractor's own profile ----------
export async function profilePage(env, user, { welcome = false, notice = null } = {}) {
  const c = await contractorRow(env, user.id);
  const docs = (await env.DB.prepare("SELECT * FROM contractor_docs WHERE contractor_id = ? ORDER BY id DESC").bind(user.id).all()).results;
  const cr = await credibility(env, user.id);
  const have = (k) => docs.find((d) => d.kind === k);
  return page({ user, title: "Profile", body: html`
    ${welcome ? html`<div class="notice"><b>You're in.</b> Send the three checks below (ID, insurance, WCB) and connect payouts. Our office vets new trades within two business days, then jobs open up to you.</div>` : ""}
    ${notice ? html`<div class="notice">${notice}</div>` : ""}
    <p class="label">${c.business}</p>${headline("Your profile")}
    <p>${tag(c.status === "approved" ? "approved_trade" : c.status, c.status)} ${badges(cr)}</p><p>${statsLine(cr)}</p>
    <div class="grid2">
      <section class="card stack"><h2>What customers see</h2>
        <form method="post" action="/profile" class="stack">
          <label class="field">Business name<input name="business" value="${c.business}" required></label>
          <fieldset class="field"><legend>Trades</legend><div class="chips">${TRADES.map((t) => html`<label class="chip"><input type="checkbox" name="trades" value="${t}"${c.trades.split(",").includes(t) ? " checked" : ""}> ${t}</label>`)}</div></fieldset>
          <label class="field">Areas you cover<input name="areas" value="${c.areas}"></label>
          <div class="two"><label class="field">Years in business<input name="years" inputmode="numeric" value="${c.years ?? ""}"></label><label class="field">Website<input name="website" value="${c.website || ""}"></label></div>
          <label class="field">About your business<textarea name="about" placeholder="What you're best at, crew size, warranty you give.">${c.about || ""}</textarea></label>
          <button class="btn solid" type="submit">Save</button>
        </form>
      </section>
      <section class="card stack"><h2>Your checks</h2>
        <p class="muted small">Each one adds a badge customers see next to your bids. ID, insurance and WCB make you <b>Door Men verified</b>. We remind you before anything expires.</p>
        <ul class="docs">${Object.entries(DOCS).map(([k, d]) => { const x = have(k); return html`<li><span><b>${d.name}</b>${d.needs && !(x && x.status === "verified") ? html` <span class="flag">needed</span>` : ""}<br><span class="fine">${d.ask}</span></span><span>${x ? html`${tag(x.status === "verified" ? "approved" : x.status, x.status)}${x.expires_on ? html`<br><span class="fine">to ${day(x.expires_on)}</span>` : ""}` : html`<span class="fine">Not sent</span>`}</span></li>`; })}</ul>
        <form method="post" action="/profile/docs" enctype="multipart/form-data" class="stack">
          <label class="field">Which check<select name="kind">${Object.entries(DOCS).map(([k, d]) => html`<option value="${k}">${d.name}</option>`)}</select></label>
          <div class="two"><label class="field">Number or details<input name="detail" placeholder="Policy, account or ticket number"></label><label class="field">Expires<input name="expires_on" type="date"></label></div>
          <label class="field">Photo or PDF<input type="file" name="photos" accept="image/*,application/pdf" capture="environment" data-shrink></label>
          <button class="btn" type="submit">Send for checking</button>
        </form>
      </section>
      <section class="card stack"><h2>Payouts</h2>
        ${c.payouts_ready ? html`<p>Payouts are connected. Approved stages are paid to your bank account.</p>` : html`<p>Connect your bank account through Stripe so approved stages can be paid to you. Takes about five minutes.</p>
        <form method="post" action="/profile/payouts"><button class="btn hi" type="submit">Connect payouts</button></form>`}
      </section>
    </div>` });
}

export async function saveProfile(req, env, user) {
  const f = await form(req, { multi: true });
  const trades = [].concat(f.trades || []).filter(Boolean).map((t) => clean(t, 60)).join(",");
  if (!clean(f.business, 120)) fail(400, "Add your business name.");
  if (!trades) fail(400, "Pick at least one trade.");
  const years = f.years ? Math.max(0, Math.min(99, parseInt(f.years, 10) || 0)) : null;
  const site = clean(f.website, 200);
  await env.DB.prepare("UPDATE contractors SET business = ?, trades = ?, areas = ?, years = ?, website = ?, about = ? WHERE user_id = ?")
    .bind(clean(f.business, 120), trades, clean(f.areas, 200) || "", years, site && /^https?:\/\//.test(site) ? site : site ? "https://" + site : null, clean(f.about, 1500), user.id).run();
  return redirect("/profile");
}

export async function addDoc(req, env, user) {
  const fd = await req.formData();
  const kind = String(fd.get("kind") || "");
  if (!DOCS[kind]) fail(400, "Pick which check this is.");
  const exp = String(fd.get("expires_on") || "");
  const ids = await saveUploads(env, req, fd, { user, kind: "doc", max: 1 });
  await env.DB.prepare("INSERT INTO contractor_docs (contractor_id, kind, detail, expires_on, file_id) VALUES (?,?,?,?,?)")
    .bind(user.id, kind, clean(fd.get("detail"), 200), /^\d{4}-\d{2}-\d{2}$/.test(exp) ? exp : null, ids[0] || null).run();
  await audit(env, user, null, "doc_sent", kind, req);
  return redirect("/profile");
}

// Stripe Express account for payouts (simulated: marked ready straight away)
export async function connectPayouts(req, env, user, site) {
  const c = await contractorRow(env, user.id);
  if (!stripeOn(env)) {
    await env.DB.prepare("UPDATE contractors SET payouts_ready = 1, stripe_account = COALESCE(stripe_account, 'acct_simulated_' || user_id) WHERE user_id = ?").bind(user.id).run();
    await releaseWaiting(env, user.id);
    return redirect("/profile");
  }
  let acct = c.stripe_account;
  if (!acct) {
    const a = await stripe(env, "POST", "accounts", { type: "express", country: "CA", email: c.email, business_profile: { name: c.business }, capabilities: { transfers: { requested: true } }, metadata: { doormen_user: user.id } });
    acct = a.id;
    await env.DB.prepare("UPDATE contractors SET stripe_account = ? WHERE user_id = ?").bind(acct, user.id).run();
  }
  const link = await stripe(env, "POST", "account_links", { account: acct, refresh_url: site + "/profile", return_url: site + "/profile/payouts/back", type: "account_onboarding" });
  return redirect(link.url);
}
export async function payoutsBack(env, user) {
  const c = await contractorRow(env, user.id);
  if (c.stripe_account && stripeOn(env)) {
    const a = await stripe(env, "GET", "accounts/" + c.stripe_account);
    if (a.payouts_enabled || a.charges_enabled) {
      await env.DB.prepare("UPDATE contractors SET payouts_ready = 1 WHERE user_id = ?").bind(user.id).run();
      await releaseWaiting(env, user.id);
    }
  }
  return redirect("/profile");
}

// ---------- public profile (customers comparing bids) ----------
export async function publicProfile(env, user, uid) {
  const c = await contractorRow(env, uid);
  if (!c || c.status !== "approved") fail(404, "We couldn't find that contractor.");
  const cr = await credibility(env, uid);
  const rv = (await env.DB.prepare("SELECT r.stars, r.body, r.created_at, j.trade, j.area FROM reviews r JOIN jobs j ON j.id = r.job_id WHERE r.to_user = ? AND r.from_party = 'customer' ORDER BY r.created_at DESC LIMIT 20").bind(uid).all()).results;
  return page({ user, title: c.business, body: html`<p class="label">${c.trades.split(",").join(" · ")}</p>${headline(c.business)}
    <p>${badges(cr)}</p><p>${statsLine(cr)}</p>
    <div class="grid2"><section class="card stack"><h2>About</h2><p>${c.about || "No description yet."}</p>
      <dl class="kv"><dt>Areas</dt><dd>${c.areas}</dd>${c.years != null ? html`<dt>In business</dt><dd>${c.years} years</dd>` : ""}${c.website ? html`<dt>Website</dt><dd><a href="${c.website}" rel="noopener nofollow" target="_blank">${c.website.replace(/^https?:\/\//, "")}</a></dd>` : ""}</dl></section>
    <section class="card stack"><h2>Reviews from customers here</h2>${rv.length ? rv.map((r) => html`<div class="review"><b>${"★".repeat(r.stars)}${"☆".repeat(5 - r.stars)}</b> <span class="fine">${r.trade}, ${r.area}</span><p>${r.body || ""}</p></div>`) : html`<p class="muted">No reviews yet. Every review here is from a customer whose job was paid through The Door Men.</p>`}</section></div>` });
}
