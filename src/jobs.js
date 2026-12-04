// Jobs: the public start page, posting a job with photos, the contractor job board, "My jobs", and the job page
// that holds everything (bids, agreement, money, the loop, contacts, tickets, reviews).
import { fail, form, clean, audit, redirect, randomToken, createSession, sessionCookie, day, when } from "./lib.js";
import { page, html, raw, headline, money, tag } from "./html.js";
import { TRADES, createCustomer } from "./auth.js";
import { jobById, roleOn, mustRole } from "./access.js";
import { saveUploads, listFiles } from "./files.js";
import { bidsFor, bidForm, compareBids, biddingClosed } from "./bids.js";
import { questionsSection, manageSection } from "./jobtools.js";
import { notify } from "./notify.js";
import { nextStep } from "./nextstep.js";
import { currentAgreement, agreementSection } from "./agreement.js";
import { stagesOf, moneySection } from "./money.js";
import { loopSection } from "./loop.js";
import { ticketsFor, ticketsSection } from "./tickets.js";
import { contractorRow } from "./contractors.js";
import { scheduleSection, pendingProposal } from "./schedule.js";

const ref = () => "DM-" + randomToken(3).toUpperCase().slice(0, 5);

export function home(user) {
  return page({ user, title: "One door for every job", body: html`
  <section class="hero">
    <p class="label">Edmonton · homes and businesses</p>
    <h1>Post a job. Vetted trades bid<span class="dot">.</span> Your money waits until the work is done<span class="dot">.</span></h1>
    <p class="lede">Snap a few photos, say what you need, and get bids from contractors we've checked. Pick one, sign one agreement, and pay stage by stage. We hold each payment until you approve the work.</p>
    <p class="ctarow"><a class="btn hi" href="/jobs/new">Post a job, free</a><a class="btn" href="/for-trades">I'm a contractor</a></p>
  </section>
  <section class="steps3">
    <div><span class="num">1</span><h3>Post it</h3><p>Photos from your phone and a few lines. Two minutes.</p></div>
    <div><span class="num">2</span><h3>Compare bids</h3><p>Price, stages, reviews and the checks we've done, side by side.</p></div>
    <div><span class="num">3</span><h3>Pay as it's done</h3><p>Fund one stage, approve it, the contractor gets paid. Repeat.</p></div>
  </section>
  <section class="card stack trust">
    <h2>Why it's safer</h2>
    <ul class="ticks">
      <li><b>Checked contractors.</b> ID, liability insurance and WCB clearance before they can bid. Licences, trade tickets and references show as badges.</li>
      <li><b>Money held per stage.</b> You never pay for work that isn't done.</li>
      <li><b>One written agreement.</b> Signed on your phone. Changes only by a written ticket both sides accept.</li>
      <li><b>A referee, not a side.</b> If you disagree, either of you opens a ticket and we propose a fair fix.</li>
    </ul>
  </section>` });
}

export function forTrades(user) {
  return page({ user, title: "For contractors", body: html`<section class="hero dark"><p class="label">For trades</p>
    <h1>Jobs with photos. Paid stage by stage<span class="dot">.</span></h1>
    <p class="lede">See the job before you drive out. Bid in stages. Each stage is funded before you start it, and paid out when the customer approves it. No chasing invoices.</p>
    <p class="ctarow"><a class="btn hi" href="/signup?as=contractor">Apply to join</a><a class="btn" href="/signin">Sign in</a></p></section>
    <section class="steps3"><div><span class="num">1</span><h3>Get vetted</h3><p>ID, insurance and WCB. We check within two business days.</p></div>
    <div><span class="num">2</span><h3>Bid from your phone</h3><p>Scope, stages, start date. Edit it until the customer picks.</p></div>
    <div><span class="num">3</span><h3>Get paid on approval</h3><p>Straight to your bank account, minus our fee.</p></div></section>
    <p class="fine">Fee: 5% of the first $5,000 of a job, 3% up to $50,000, 1.5% above. Nothing to join, nothing if you don't win.</p>` });
}

export function howPage(user) {
  return page({ user, title: "How it works", body: html`<section class="card narrow stack">${headline("How The Door Men works")}
    <p>The Door Men runs the bidding, writes the agreement and keeps the record of every message, a bit like a real estate brokerage handles a sale. We stay neutral: we don't represent the customer or the contractor, and we're not the general contractor.</p>
    <h3>Your money</h3><p>You pay The Door Men, not the contractor, one stage at a time. We hold it and pay the contractor when you approve the stage. That's an agreement between you and us, Part B of every job agreement. <a href="/terms">Read the payment terms</a>.</p>
    <h3>Changes and disagreements</h3><p>There's no phone line for changing a job. Either side opens a ticket. We review it, propose a fair resolution, and send it to both. If both accept, it becomes part of the agreement. While a ticket about a stage is open, that stage's money stays held.</p>
    <h3>Signing</h3><p>You sign by typing your name. We record who signed, when, from where, and a fingerprint of the exact text. That's a valid electronic signature in Alberta; no separate signing service needed.</p></section>` });
}

export function privacyPage(user) {
  return page({ user, title: "Privacy and terms", body: html`<section class="card narrow stack">${headline("Privacy and terms")}
    <p><b>What we keep.</b> Your name, email, phone, the job address, photos and messages on your jobs, bids, agreements and signatures, and payment records. Card and bank details are held by Stripe, never by us.</p>
    <p><b>Who sees it.</b> Contractors bidding see the job, its photos and the neighbourhood, never your street address or contact details. The contractor you choose sees the address and your contact details. The Door Men's office sees everything on a job so it can referee fairly.</p>
    <p><b>Why.</b> To run the job, hold and release payments, settle tickets and keep the record both sides agreed to. Not sold, not shared for marketing.</p>
    <p><b>Your rights (Alberta PIPA).</b> Ask us for a copy of your information or to correct it. Payment and agreement records are kept as long as the law requires.</p>
    <p class="fine">Draft for review by a lawyer before launch.</p></section>` });
}

// ---------- post a job ----------
export function newJobPage(user, { error = null, vals = {} } = {}) {
  return page({ user, title: "Post a job", body: html`<section class="card narrow stack">
    <p class="label">Free · takes two minutes</p>${headline("What needs doing?")}
    ${error ? html`<p class="err">${error}</p>` : ""}
    <form method="post" action="/jobs" enctype="multipart/form-data" class="stack" data-jobform>
      <div class="camera"><label class="btn hi camerabtn"><input type="file" name="photos" accept="image/*" capture="environment" multiple data-shrink data-preview="jp">Take photos</label>
        <label class="btn ghost"><input type="file" name="photos" accept="image/*" multiple data-shrink data-preview="jp">Choose from my photos</label></div>
      <div class="thumbs" id="jp"></div>
      <p class="fine">The whole room or area first, then close-ups. Up to 12. Photos are shrunk on your phone so they send fast.</p>
      <label class="field">Short title<input name="title" required maxlength="100" placeholder="Retile main bathroom shower" value="${vals.title || ""}"></label>
      <label class="field">Kind of work<select name="trade">${TRADES.map((t) => html`<option${t === vals.trade ? raw(" selected") : ""}>${t}</option>`)}</select></label>
      <label class="field">Describe it<textarea name="description" required placeholder="What's there now, what you want, materials you've picked, anything we should know.">${vals.description || ""}</textarea></label>
      <div class="two"><label class="field">Neighbourhood or town (bidders see this)<input name="area" required placeholder="Terwillegar, Edmonton" value="${vals.area || ""}"></label><label class="field">Street address (only the contractor you pick sees it)<input name="address" autocomplete="street-address" value="${vals.address || ""}"></label></div>
      <div class="two"><label class="field">Budget, if you have one<select name="budget"><option value="">Not sure</option>${["Under $1,000", "$1,000 to $5,000", "$5,000 to $15,000", "$15,000 to $50,000", "$50,000 to $150,000", "Over $150,000"].map((b) => html`<option${b === vals.budget ? raw(" selected") : ""}>${b}</option>`)}</select></label>
        <label class="field">When<select name="timing">${["As soon as possible", "Within a month", "In 1 to 3 months", "Just getting prices"].map((b) => html`<option${b === vals.timing ? raw(" selected") : ""}>${b}</option>`)}</select></label></div>
      <label class="field">Bids close in<select name="days"><option value="3">3 days</option><option value="7" selected>7 days</option><option value="14">14 days</option></select></label>
      ${user ? "" : html`<div class="stack acct"><h3>Your account, so you can see the bids</h3>
        <div class="two"><label class="field">Your name<input name="name" autocomplete="name" required value="${vals.name || ""}"></label><label class="field">This is for<select name="customer_kind"><option value="home">My home</option><option value="business"${vals.customer_kind === "business" ? raw(" selected") : ""}>A business or building</option></select></label></div>
        <div class="two"><label class="field">Email<input name="email" type="email" autocomplete="email" required value="${vals.email || ""}"></label><label class="field">Phone (only the contractor you pick sees it)<input name="phone" type="tel" autocomplete="tel" value="${vals.phone || ""}"></label></div>
        <label class="field">Choose a password (10+ characters, a letter and a number)<input name="password" type="password" autocomplete="new-password" required minlength="10"></label>
        <label class="check"><input type="checkbox" name="terms" required> <span>I agree to the <a href="/privacy" target="_blank">privacy notice</a> and <a href="/terms" target="_blank">payment terms</a>, and that The Door Men keeps a record of messages on each job.</span></label>
        <p class="fine">Already have an account? <a href="/signin?next=/jobs/new">Sign in</a> first.</p></div>`}
      <button class="btn hi" type="submit">Post my job</button>
    </form></section>` });
}

export async function createJob(req, env, user) {
  const fd = await req.formData();
  const vals = Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === "string"));
  let cookie = null;
  try {
    const title = clean(vals.title, 100), desc = clean(vals.description, 4000), area = clean(vals.area, 100);
    if (!title || !desc || !area) fail(400, "Add a title, a description and the neighbourhood.");
    if (!user) {   // a visitor: make their account with the job, in one go
      user = await createCustomer(env, req, vals);
      cookie = sessionCookie(await createSession(env, user), req);
    }
    const trade = TRADES.includes(vals.trade) ? vals.trade : "Other";
    const days = [3, 7, 14].includes(Number(vals.days)) ? Number(vals.days) : 7;
    const r = await env.DB.prepare("INSERT INTO jobs (ref, customer_id, title, trade, description, address, area, budget, timing, kind, bids_close_at) VALUES (?,?,?,?,?,?,?,?,?,?, datetime('now', ?))")
      .bind(ref(), user.id, title, trade, desc, clean(vals.address, 200), area, clean(vals.budget, 40), clean(vals.timing, 40), user.customer_kind === "business" ? "business" : "home", `+${days} days`).run();
    const id = r.meta.last_row_id;
    await saveUploads(env, req, fd, { user, jobId: id, kind: "photo", max: 12 });
    await audit(env, user, id, "job_posted", trade, req);
    const trades = (await env.DB.prepare("SELECT user_id FROM contractors WHERE status = 'approved' AND (',' || trades || ',') LIKE ? LIMIT 200").bind(`%,${trade},%`).all()).results;
    for (const t of trades) await notify(env, t.user_id, { jobId: id, text: `New ${trade.toLowerCase()} job in ${area}: ${title}. Bids close in ${days} days.`, link: `/jobs/${id}`, chatty: true });
    return redirect(`/jobs/${id}?posted=1`, cookie ? { "set-cookie": cookie } : {});
  } catch (e) {
    delete vals.password;
    if (e.status && e.status < 500) return newJobPage(user, { error: e.message + (user ? "" : " Your photos need choosing again."), vals });
    throw e;
  }
}

// ---------- lists ----------
const jobRow = (j, extra = "") => html`<a class="row" href="/jobs/${j.id}"><span class="n">${j.trade.slice(0, 2).toUpperCase()}</span><span class="t"><b>${j.title}</b><span>${j.area} · ${j.trade}${j.budget ? ` · ${j.budget}` : ""}</span><span>${tag(j.status)} ${extra}</span></span><span class="go">›</span></a>`;

export async function myJobs(env, user) {
  if (user.role === "contractor") {
    const c = await contractorRow(env, user.id);
    const won = (await env.DB.prepare("SELECT j.* FROM jobs j JOIN bids b ON b.id = j.awarded_bid_id WHERE b.contractor_id = ? ORDER BY j.id DESC").bind(user.id).all()).results;
    const bids = (await env.DB.prepare("SELECT j.*, b.total_cents, b.status bid_status FROM bids b JOIN jobs j ON j.id = b.job_id WHERE b.contractor_id = ? AND j.status = 'open' ORDER BY b.created_at DESC").bind(user.id).all()).results;
    const todo = (await env.DB.prepare("SELECT m.*, j.title, j.id jid FROM milestones m JOIN jobs j ON j.id = m.job_id JOIN bids b ON b.id = j.awarded_bid_id WHERE b.contractor_id = ? AND m.status = 'funded'").bind(user.id).all()).results;
    return page({ user, title: "My jobs", body: html`<p class="label">${c.business}</p>${headline("My jobs")}
      ${c.status !== "approved" ? html`<div class="notice">Your account is waiting for vetting. <a href="/profile">Send your checks</a> so we can approve you.</div>` : ""}
      ${todo.length ? html`<div class="notice"><b>Ready to work:</b> ${todo.map((m) => html`<a href="/jobs/${m.jid}#money">${m.title}, stage ${m.seq}</a> `)}is funded.</div>` : ""}
      <h2>Working on</h2><div class="rows">${won.length ? won.map((j) => jobRow(j)) : html`<p class="muted">No jobs yet.</p>`}</div>
      <h2>Bids out</h2><div class="rows">${bids.length ? bids.map((j) => jobRow(j, html`your bid ${money(j.total_cents)}`)) : html`<p class="muted">No open bids. <a href="/work">Find work</a>.</p>`}</div>` });
  }
  const jobs = (await env.DB.prepare("SELECT j.*, (SELECT COUNT(*) FROM bids b WHERE b.job_id = j.id AND b.status != 'withdrawn') nbids FROM jobs j WHERE customer_id = ? ORDER BY id DESC").bind(user.id).all()).results;
  const waiting = (await env.DB.prepare("SELECT m.*, j.title, j.id jid FROM milestones m JOIN jobs j ON j.id = m.job_id WHERE j.customer_id = ? AND m.status = 'submitted'").bind(user.id).all()).results;
  return page({ user, title: "My jobs", body: html`<p class="label">Hi ${user.name.split(" ")[0]}</p>${headline("My jobs")}
    ${waiting.length ? html`<div class="notice"><b>Waiting for you:</b> ${waiting.map((m) => html`<a href="/jobs/${m.jid}#money">check stage ${m.seq} of ${m.title}</a> `)}</div>` : ""}
    <p><a class="btn hi" href="/jobs/new">Post a job</a></p>
    <div class="rows">${jobs.length ? jobs.map((j) => jobRow(j, j.status === "open" ? `${j.nbids} bid${j.nbids === 1 ? "" : "s"}` : "")) : html`<p class="muted">Nothing posted yet.</p>`}</div>` });
}

export async function workBoard(env, user, q) {
  const c = await contractorRow(env, user.id);
  const mine = c.trades.split(",").filter(Boolean);
  const trade = q.get("trade") || "";
  const list = trade ? [trade] : mine;
  const rows = (await env.DB.prepare(`SELECT j.*, (SELECT COUNT(*) FROM bids b WHERE b.job_id = j.id AND b.status != 'withdrawn') nbids, (SELECT id FROM files f WHERE f.job_id = j.id AND f.kind = 'photo' ORDER BY id LIMIT 1) photo, (SELECT total_cents FROM bids b WHERE b.job_id = j.id AND b.contractor_id = ?) mybid FROM jobs j WHERE j.status = 'open' AND (j.bids_close_at IS NULL OR j.bids_close_at > datetime('now')) ${list.length ? `AND j.trade IN (${list.map(() => "?").join(",")})` : ""} ORDER BY j.id DESC LIMIT 100`).bind(user.id, ...list).all()).results;
  // jobs in the areas the contractor covers come first
  const areas = String(c.areas || "").toLowerCase().split(",").map((a) => a.trim()).filter(Boolean);
  const near = (j) => areas.some((a) => String(j.area).toLowerCase().includes(a)) ? 0 : 1;
  rows.sort((a, b) => near(a) - near(b) || b.id - a.id);
  return page({ user, title: "Find work", body: html`<p class="label">${c.business}</p>${headline("Jobs taking bids")}
    ${c.status !== "approved" ? html`<div class="notice">You can look, but you can bid once we've vetted you. <a href="/profile">Send your checks</a>.</div>` : ""}
    <form class="chips" method="get"><select name="trade" data-autosubmit><option value="">My trades</option>${TRADES.map((t) => html`<option${t === trade ? raw(" selected") : ""}>${t}</option>`)}</select></form>
    <div class="cards">${rows.length ? rows.map((j) => html`<a class="jobcard card" href="/jobs/${j.id}">${j.photo ? html`<img src="/files/${j.photo}" alt="" loading="lazy">` : html`<div class="nophoto">${j.trade}</div>`}<div class="stack"><b>${j.title}</b><span class="fine">${j.area} · ${j.trade}${j.budget ? ` · ${j.budget}` : ""}</span><span class="fine">${j.nbids} bid${j.nbids === 1 ? "" : "s"} · closes ${day(j.bids_close_at)}${j.mybid ? html` · <b>your bid ${money(j.mybid)}</b>` : ""}</span></div></a>`) : html`<p class="muted">No open jobs in your trades right now.</p>`}</div>` });
}

// ---------- the job page ----------
export async function jobPage(env, user, id, q, { bidError = null, bidDraft = null, signError = null, signTyped = null, scheduleError = null, scheduleDraft = null } = {}) {
  const job = await jobById(env, id);
  const role = await roleOn(env, user, job);
  if (!role) fail(user ? 404 : 401, user ? "We couldn't find that job." : "Please sign in to see this job.");
  const photos = await listFiles(env, job.id);
  const before = photos.filter((f) => f.kind === "photo" && !f.ticket_id);
  const bids = role === "customer" || role === "admin" ? await bidsFor(env, job.id) : [];
  const mine = role === "bidder" ? (await bidsFor(env, job.id)).find((b) => b.contractor_id === user.id) : null;
  const a = job.status !== "open" ? await currentAgreement(env, job.id) : null;
  const ms = await stagesOf(env, job.id);
  const tickets = await ticketsFor(env, job.id);
  const customer = role === "contractor" || role === "admin" ? await env.DB.prepare("SELECT name, email, phone FROM users WHERE id = ?").bind(job.customer_id).first() : null;
  const reviews = (await env.DB.prepare("SELECT * FROM reviews WHERE job_id = ?").bind(job.id).all()).results;
  const myReview = reviews.find((r) => r.from_party === role);
  const sections = [];
  const nav = [];
  const add = (anchor, label, sec) => { if (sec && String(sec)) { nav.push([anchor, label]); sections.push(sec); } };

  add("job", "Job", html`<section class="card stack" id="job">
    ${q.get("posted") ? html`<div class="notice"><b>Posted.</b> Vetted ${job.trade.toLowerCase()} contractors can see it now. You'll get their bids here.</div>` : ""}
    <p>${job.description}</p>
    <dl class="kv"><dt>Where</dt><dd>${role === "bidder" ? job.area : `${job.address ? job.address + ", " : ""}${job.area}`}</dd>${job.budget ? html`<dt>Budget</dt><dd>${job.budget}</dd>` : ""}${job.timing ? html`<dt>When</dt><dd>${job.timing}</dd>` : ""}<dt>Bids close</dt><dd>${when(job.bids_close_at)}</dd>
    ${customer ? html`<dt>Customer</dt><dd>${customer.name}${role === "contractor" && customer.phone ? html` · <a href="tel:${customer.phone.replace(/[^0-9+]/g, "")}">${customer.phone}</a>` : ""}</dd>` : ""}</dl>
    ${before.length ? html`<div class="thumbs big">${before.map((f) => html`<a href="/files/${f.id}" target="_blank"><img src="/files/${f.id}" alt="${f.caption || "Job photo"}" loading="lazy"></a>`)}</div>` : ""}
    ${role === "customer" && ["open", "awarded", "active"].includes(job.status) ? html`<form method="post" action="/jobs/${job.id}/photos" enctype="multipart/form-data" class="inline"><label class="btn sm ghost"><input type="file" name="photos" accept="image/*" capture="environment" multiple data-shrink data-autosubmit>Add photos</label></form>` : ""}
  </section>`);

  add("manage", "Manage", manageSection(job, role, bids.filter((b) => b.status === "submitted").length));
  add("questions", "Questions", await questionsSection(env, job, role));
  if (role === "bidder") {
    const vetted = (await env.DB.prepare("SELECT status FROM contractors WHERE user_id = ?").bind(user.id).first())?.status === "approved";
    const closed = biddingClosed(job);
    add("bids", "Your bid", html`<div id="bids">${mine && mine.status === "submitted" ? html`<div class="notice">Your bid of <b>${money(mine.total_cents)}</b> is in. You can change it until the customer chooses. <form method="post" action="/jobs/${job.id}/withdraw" class="inline"><button class="btn sm ghost" type="submit">Withdraw</button></form></div>` : ""}
      ${job.status !== "open" ? "" : !vetted ? html`<div class="notice">You can bid once our office has vetted you. <a href="/profile">Send your checks</a>.</div>` : closed ? html`<div class="notice">Bidding on this job has closed.</div>` : bidForm(job, mine && mine.status !== "withdrawn" ? mine : null, { error: bidError, draft: bidDraft })}</div>`);
  }
  if ((role === "customer" || role === "admin") && (job.status === "open" || bids.length)) add("bids", `Bids (${bids.filter((b) => b.status !== "withdrawn").length})`, html`<section id="bids" class="stack"><h2>Bids</h2>${await compareBids(env, job, bids)}</section>`);
  let sum = null;
  if (a && job.awarded_bid_id) {
    const b = await env.DB.prepare("SELECT b.*, c.business FROM bids b JOIN contractors c ON c.user_id = b.contractor_id WHERE b.id = ?").bind(job.awarded_bid_id).first();
    if (b) sum = { business: b.business, total: ms.reduce((t, m) => t + m.amount_cents, 0), stages: ms.length, start: b.start_on, days: b.days, warranty: b.warranty };
  }
  const proposal = job.status === "awarded" ? await pendingProposal(env, job.id) : null;
  if (role !== "bidder") add("schedule", "Dates", scheduleSection(job, ms, role, proposal, { error: scheduleError, draft: scheduleDraft }));
  if (a) add("agreement", "Agreement", agreementSection(job, a, role, user, { error: signError, typed: signTyped, sum }));
  if (ms.length && role !== "bidder") add("money", "Money", moneySection(env, job, ms, role, photos));
  if (role !== "bidder") add("tickets", "Tickets", ticketsSection(job, tickets, role));
  if (role !== "bidder" && job.status !== "open") add("loop", "The loop", await loopSection(env, job, role, user, q.get("ch") || "all"));
  if ((job.status === "complete" || job.status === "closed") && (role === "customer" || role === "contractor")) add("review", "Review", html`<section class="card stack" id="review"><h2>${job.status === "closed" ? "Loop closed" : "Close the loop"}</h2>
    ${myReview ? html`<p>Thanks, your review is in.</p>` : html`<form method="post" action="/jobs/${job.id}/review" class="stack"><p>${role === "customer" ? "How did the contractor do? Your review is tied to a paid job, so it counts." : "How was working with this customer?"}</p>
      <div class="stars">${[5, 4, 3, 2, 1].map((n) => html`<label><input type="radio" name="stars" value="${n}" required${n === 5 ? raw(" checked") : ""}> ${"★".repeat(n)}</label>`)}</div>
      ${role === "customer" ? html`<label class="check"><input type="checkbox" name="on_time" checked> <span>Finished when they said they would</span></label>` : ""}
      <label class="field">A few words<textarea name="body"></textarea></label><button class="btn hi" type="submit">Send and close the loop</button></form>`}</section>`);

  const step = await nextStep(env, user, job, role, { bids, mine, a, ms, tickets, myReview, proposal });
  return page({ user, title: job.title, body: html`<p class="label">${job.ref} · ${job.trade} · ${job.kind === "business" ? "Commercial" : "Home"}</p>${headline(job.title)}<p>${tag(job.status)}</p>
    ${step}<nav class="tabs sticky">${nav.map(([h, l]) => html`<a href="#${h}">${l}</a>`)}</nav>${sections}` });
}

export async function addPhotos(req, env, user, id) {
  const job = await jobById(env, id);
  await mustRole(env, user, job, "customer", "contractor");
  const fd = await req.formData();
  await saveUploads(env, req, fd, { user, jobId: job.id, kind: "photo", max: 12 });
  return redirect(`/jobs/${job.id}#job`);
}

export async function review(req, env, user, id) {
  const job = await jobById(env, id);
  const role = await mustRole(env, user, job, "customer", "contractor");
  if (!["complete", "closed"].includes(job.status)) fail(400, "Reviews open when the last stage is paid.");
  const f = await form(req);
  const stars = Math.max(1, Math.min(5, parseInt(f.stars, 10) || 5));
  const bid = await env.DB.prepare("SELECT contractor_id FROM bids WHERE id = ?").bind(job.awarded_bid_id).first();
  const to = role === "customer" ? bid.contractor_id : job.customer_id;
  await env.DB.prepare("INSERT OR IGNORE INTO reviews (job_id, from_party, from_user, to_user, stars, on_time, body) VALUES (?,?,?,?,?,?,?)").bind(job.id, role, user.id, to, stars, role === "customer" ? (f.on_time ? 1 : 0) : null, clean(f.body, 1500)).run();
  const n = await env.DB.prepare("SELECT COUNT(*) n FROM reviews WHERE job_id = ?").bind(job.id).first();
  if (n.n >= 2) {
    await env.DB.prepare("UPDATE jobs SET status = 'closed', closed_at = datetime('now') WHERE id = ? AND status = 'complete'").bind(job.id).run();
    await env.DB.prepare("INSERT INTO messages (job_id, channel, user_id, body) VALUES (?, 'all', ?, 'Both reviews are in. The loop is closed. Photos, the agreement and every message stay here for your records.')").bind(job.id, user.id).run();
  }
  await audit(env, user, job.id, "review", String(stars), req);
  return redirect(`/jobs/${job.id}#review`);
}
