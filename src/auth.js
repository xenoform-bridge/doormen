// Accounts: customers (homeowners and businesses), contractors, and The Door Men's own staff (admin).
import { fail, form, clean, checkEmail, hashPassword, sameHash, checkPasswordStrength, createSession, sessionCookie, clearCookie, redirect, audit, rateLimit, sha256 } from "./lib.js";
import { page, html, headline } from "./html.js";

export const TRADES = ["General renovation", "Plumbing", "Electrical", "HVAC and furnace", "Roofing", "Flooring and tile", "Painting", "Drywall", "Carpentry and framing", "Windows and doors", "Concrete", "Landscaping", "Fencing and decks", "Kitchens and cabinets", "Basement development", "Handyman", "Snow removal", "Junk removal", "Cleaning", "Commercial fit-out", "Other"];

export function need(user, ...roles) {
  if (!user) fail(401, "Please sign in first.");
  if (roles.length && !roles.includes(user.role)) fail(403, "That page isn't for your account.");
  return user;
}

const field = (label, input) => html`<label class="field">${label}${input}</label>`;

export function signinPage({ error = null, next = "" } = {}) {
  return page({ title: "Sign in", body: html`<section class="card narrow">
    ${headline("Welcome back")}
    ${error ? html`<p class="err">${error}</p>` : ""}
    <form method="post" action="/signin" class="stack">
      <input type="hidden" name="next" value="${next}">
      ${field("Email", html`<input name="email" type="email" autocomplete="email" required>`)}
      ${field("Password", html`<input name="password" type="password" autocomplete="current-password" required>`)}
      <button class="btn solid" type="submit">Sign in</button>
    </form>
    <p class="fine">New here? <a href="/signup?as=customer">Post a job</a> or <a href="/signup?as=contractor">join as a contractor</a>.</p>
  </section>` });
}

export function signupPage(as = "customer", { error = null, vals = {} } = {}) {
  const trade = as === "contractor";
  return page({ title: trade ? "Join as a contractor" : "Create your account", body: html`<section class="card narrow">
    <p class="label">${trade ? "For trades" : "For customers"}</p>
    ${headline(trade ? "Bid on jobs that come with photos" : "Get bids from vetted trades")}
    <p class="muted">${trade ? "Jobs arrive with photos and a clear scope. Bid from your phone. Each stage is funded before you start it, and paid when the customer approves it." : "Post your job once with a few photos. Vetted contractors bid. You pick, sign one agreement, and your money is held until each stage is done."}</p>
    ${error ? html`<p class="err">${error}</p>` : ""}
    <form method="post" action="/signup" class="stack">
      <input type="hidden" name="as" value="${as}">
      ${field("Your name", html`<input name="name" autocomplete="name" required value="${vals.name || ""}">`)}
      ${trade ? field("Business name", html`<input name="business" required value="${vals.business || ""}">`) : field("This is for", html`<select name="customer_kind"><option value="home">My home</option><option value="business"${vals.customer_kind === "business" ? " selected" : ""}>A business or building</option></select>`)}
      <div class="two">${field("Email", html`<input name="email" type="email" autocomplete="email" required value="${vals.email || ""}">`)}${field("Phone", html`<input name="phone" type="tel" autocomplete="tel" value="${vals.phone || ""}">`)}</div>
      ${field("Password (10+ characters, a letter and a number)", html`<input name="password" type="password" autocomplete="new-password" required minlength="10">`)}
      ${trade ? html`<fieldset class="field"><legend>What you do</legend><div class="chips">${TRADES.map((t) => html`<label class="chip"><input type="checkbox" name="trades" value="${t}"> ${t}</label>`)}</div></fieldset>
        ${field("Areas you cover", html`<input name="areas" placeholder="Edmonton, St. Albert, Sherwood Park" value="${vals.areas || ""}">`)}` : ""}
      <label class="check"><input type="checkbox" name="terms" required> <span>I agree to the <a href="/privacy" target="_blank">privacy notice and terms</a>, and that The Door Men keeps a record of messages on each job.</span></label>
      <button class="btn hi" type="submit">${trade ? "Apply to join" : "Create my account"}</button>
    </form>
    <p class="fine">Already have an account? <a href="/signin">Sign in</a>.</p>
  </section>` });
}

export async function signup(req, env) {
  const f = await form(req, { multi: true });
  const as = f.as === "contractor" ? "contractor" : "customer";
  try {
    await rateLimit(env, req, "signup", 10, 60);
    const name = clean(f.name, 100); if (!name) fail(400, "Add your name.");
    const email = checkEmail(f.email);
    checkPasswordStrength(f.password);
    if (!f.terms) fail(400, "Please agree to the terms to continue.");
    const exists = await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(email).first();
    if (exists) fail(400, "There's already an account with that email. Sign in instead.");
    const trades = [].concat(f.trades || []).filter(Boolean).map((t) => clean(t, 60)).join(",");
    if (as === "contractor") { if (!clean(f.business, 120)) fail(400, "Add your business name."); if (!trades) fail(400, "Pick at least one trade."); }
    const { hash, salt } = await hashPassword(f.password);
    const r = await env.DB.prepare("INSERT INTO users (role, name, email, phone, pw_hash, pw_salt, customer_kind) VALUES (?,?,?,?,?,?,?)")
      .bind(as, name, email, clean(f.phone, 40), hash, salt, as === "customer" ? (f.customer_kind === "business" ? "business" : "home") : null).run();
    const id = r.meta.last_row_id;
    if (as === "contractor") await env.DB.prepare("INSERT INTO contractors (user_id, business, trades, areas) VALUES (?,?,?,?)").bind(id, clean(f.business, 120), trades, clean(f.areas, 200) || "Edmonton").run();
    await audit(env, { id }, null, "signup", as, req);
    const token = await createSession(env, { id });
    return redirect(as === "contractor" ? "/profile?welcome=1" : "/jobs/new", { "set-cookie": sessionCookie(token, req) });
  } catch (e) {
    if (e.status && e.status < 500) return signupPage(as, { error: e.message, vals: f });
    throw e;
  }
}

export async function signin(req, env) {
  const f = await form(req);
  await rateLimit(env, req, "signin_fail", 20, 15);
  const email = clean(f.email, 200)?.toLowerCase();
  const u = email && await env.DB.prepare("SELECT * FROM users WHERE email = ? AND status = 'active'").bind(email).first();
  const ok = u && sameHash((await hashPassword(String(f.password || ""), u.pw_salt)).hash, u.pw_hash);
  if (!ok) { await audit(env, null, null, "signin_fail", null, req); return signinPage({ error: "That email and password don't match.", next: f.next }); }
  const token = await createSession(env, u);
  await audit(env, u, null, "signin", null, req);
  const next = /^\/[a-z0-9/?=&_-]*$/i.test(f.next || "") ? f.next : u.role === "admin" ? "/desk" : "/my";
  return redirect(next, { "set-cookie": sessionCookie(token, req) });
}

export async function signout(req, env, user) {
  if (user) await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(user.sessionHash).run();
  return redirect("/", { "set-cookie": clearCookie() });
}

// First staff account, once, with the SETUP_TOKEN secret
export async function setup(req, env) {
  const f = await form(req);
  if (!env.SETUP_TOKEN || !f.token || !sameHash(await sha256(f.token), await sha256(env.SETUP_TOKEN))) fail(403, "Wrong setup token.");
  const any = await env.DB.prepare("SELECT id FROM users WHERE role = 'admin'").first();
  if (any) fail(400, "Setup is already done.");
  checkPasswordStrength(f.password);
  const { hash, salt } = await hashPassword(f.password);
  await env.DB.prepare("INSERT INTO users (role, name, email, pw_hash, pw_salt) VALUES ('admin',?,?,?,?)").bind(clean(f.name, 100) || "The Door Men", checkEmail(f.email), hash, salt).run();
  return redirect("/signin");
}
