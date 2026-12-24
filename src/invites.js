// Invited bids: the front door. The Door Men sends a job to trades it knows; each gets a private link, gives one price
// and two dates, and signs with a finger. No account, no payments. The desk side sits behind the admin sign-in.
//
// What a trade can see is decided in ONE place, tradeView(). It never includes the private note, another trade's bid,
// how many trades were asked, or anyone's contact details.
import { fail, clean, nowIso, toMs, sha256, audit, rateLimit, siteUrl, ip } from "./lib.js";
import { notifyDesk } from "./notify.js";
import { MAX_BYTES } from "./files.js";
import { html } from "./html.js";

const COMPANY = "The Door Men";
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
const PRIVATE = { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff" };
const reply = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", ...PRIVATE } });
const ms = (iso) => iso ? toMs(iso) : undefined;
const all = async (env, sql, ...b) => (await env.DB.prepare(sql).bind(...b).all()).results;
const one = (env, sql, ...b) => env.DB.prepare(sql).bind(...b).first();

// ---------- the page both sides open (public/bids/) ----------
export function shell(side) {
  return new Response(String(html`<!doctype html>
<html lang="en-CA" data-side="${side}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
<meta name="theme-color" content="#1F2D25">
<meta name="robots" content="noindex, nofollow">
<title>${side === "trade" ? "A job from " + COMPANY : COMPANY + " bids"}</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/bids/style.css">
<script src="/bids/signature.js" defer></script>
<script src="/bids/paper.js" defer></script>
<script src="/bids/store.js" defer></script>
<script src="/bids/app.js" defer></script>
</head>
<body>
<div id="app"><p class="wait">${side === "trade" ? "Opening your job" : "Opening your jobs"}</p></div>
<dialog id="dlg" aria-labelledby="dt"></dialog>
<p id="say" role="status" aria-live="polite"></p>
</body>
</html>`), { headers: { "content-type": "text/html; charset=utf-8", "content-security-policy": CSP, ...PRIVATE } });
}

// ---------- reading ----------
const BID = `SELECT b.*, s.price_cents, s.start_on, s.finish_on, s.name signer, s.strokes, s.signed_at, s.job_rev, s.paper,
  o.name ok_name, o.strokes ok_strokes, o.signed_at ok_at
  FROM invite_bids b LEFT JOIN invite_signatures s ON s.id = b.signature_id LEFT JOIN invite_signatures o ON o.id = b.approval_id`;
const signed = (b) => b.signature_id ? { price: b.price_cents / 100, start: b.start_on, finish: b.finish_on, signer: b.signer, sig: JSON.parse(b.strokes), signedAt: ms(b.signed_at), snap: JSON.parse(b.paper) } : {};
const approved = (b) => b.approval_id ? { ok: { name: b.ok_name, sig: JSON.parse(b.ok_strokes), at: ms(b.ok_at) } } : {};
const items = (j) => JSON.parse(j.items).map(({ t, d, photo }) => ({ t, ...(d ? { d } : {}), ...(photo ? { photo: String(photo) } : {}) }));
const mats = (j) => JSON.parse(j.mats).map(({ q, n, p, about }) => ({ q, n, p, ...(about ? { about: true } : {}) }));
async function sender(env, ownerId) {
  const u = await one(env, "SELECT name FROM users WHERE id = ?", ownerId);
  const name = u && !/door\s*men/i.test(u.name) ? u.name : COMPANY;
  return { name, first: name === COMPANY ? COMPANY : name.split(/\s+/)[0] };
}

/** Everything a trade is ever sent, and nothing else. */
export function tradeView(j, b, me) {
  return {
    me,
    job: { address: j.address, place: j.place || "", buy: j.buy, items: items(j), mats: mats(j), rev: j.rev },
    bid: { name: b.name, ...(b.ask ? { ask: { t: b.ask, at: ms(b.ask_at) } } : {}), ...signed(b), ...approved(b), ...(b.passed_at ? { passAt: ms(b.passed_at) } : {}) },
  };
}

/** The desk's whole picture. Admins only. */
async function deskState(env, user) {
  const jobs = {}, trades = {}, bids = {}, notes = {};
  for (const j of await all(env, "SELECT * FROM invite_jobs WHERE deleted_at IS NULL ORDER BY id")) {
    jobs[j.id] = { address: j.address, place: j.place || "", buy: j.buy, items: items(j), mats: mats(j), rev: j.rev, at: ms(j.created_at) };
    if (j.note) notes[j.id] = { t: j.note };
  }
  for (const t of await all(env, "SELECT * FROM invite_trades WHERE deleted_at IS NULL ORDER BY id")) trades[t.id] = { name: t.name, contact: t.contact || "" };
  for (const b of await all(env, BID + " JOIN invite_jobs j ON j.id = b.job_id WHERE b.removed_at IS NULL AND j.deleted_at IS NULL ORDER BY b.id")) {
    bids[b.id] = { job: String(b.job_id), trade: String(b.trade_id), name: b.name, at: ms(b.created_at), sentAt: ms(b.sent_at), openedAt: ms(b.opened_at), toldAt: ms(b.told_at), passAt: ms(b.passed_at),
      ...(b.ask ? { ask: { t: b.ask, at: ms(b.ask_at) } } : {}), ...(b.signature_id ? { rev: b.job_rev } : {}), ...signed(b), ...approved(b) };
  }
  return { me: await sender(env, user.id), jobs, trades, bids, notes };
}

// ---------- checking what comes in ----------
async function body(req, max = 400_000) {
  if (!/^application\/json/.test(req.headers.get("content-type") || "")) fail(415, "Send it from the page.");
  const t = await req.text();
  if (t.length > max) fail(413, "That's too much at once.");
  try { const v = JSON.parse(t); if (v && typeof v === "object") return v; } catch { /* below */ }
  fail(400, "That didn't come through right. Load the page again.");
}
const ref = (v) => { const n = Number(v); if (!Number.isInteger(n) || n < 1) fail(404, "That isn't there any more."); return n; };
const DAY = /^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const realDay = (d) => DAY.test(d || "") && new Date(d + "T12:00:00Z").toISOString().slice(0, 10) === d;
const todayHere = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Edmonton", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

/** A finger signature: lines of x,y pairs. A dot isn't one. */
export function checkStrokes(S) {
  const bad = () => fail(400, "Sign in the box with your finger.");
  if (!Array.isArray(S) || !S.length || S.length > 300) bad();
  let dots = 0, long = 0;
  for (const s of S) {
    if (!Array.isArray(s) || s.length < 2 || s.length % 2 || (dots += s.length) > 9000) bad();
    for (const n of s) if (typeof n !== "number" || !Number.isFinite(n) || Math.abs(n) > 5000) bad();
    for (let i = 2; i < s.length; i += 2) long += Math.hypot(s[i] - s[i - 2], s[i + 1] - s[i - 1]);
  }
  if (long <= 40) bad();
  return JSON.stringify(S);
}
async function checkJob(env, d) {
  const address = clean(d.address, 200), place = clean(d.place, 120), buy = d.buy === "them" ? "them" : "us";
  if (!address) fail(400, "Put the address in.");
  if (!Array.isArray(d.items) || !d.items.length || d.items.length > 60) fail(400, "Add at least one repair, 60 at most.");
  const list = [], photos = new Set(d.items.map((i) => i && i.photo).filter(Boolean).map(ref));
  if (photos.size) {
    const r = await one(env, "SELECT COUNT(*) n FROM files WHERE kind = 'invite' AND id IN (SELECT value FROM json_each(?))", JSON.stringify([...photos]));
    if (r.n !== photos.size) fail(400, "One of the photos didn't go in. Add it again.");
  }
  for (const i of d.items) {
    const t = clean(i && i.t, 200); if (!t) fail(400, "Write a line beside every photo.");
    const x = clean(i.d, 1000), o = { t, ...(x ? { d: x } : {}) };
    if (i.photo) o.photo = ref(i.photo);
    list.push(o);
  }
  if (!Array.isArray(d.mats) || d.mats.length > 80) fail(400, "80 materials at most.");
  const M = d.mats.map((m) => {
    const n = clean(m && m.n, 160), q = Number(m.q), p = Math.round(Number(m.p) * 100) / 100;
    if (!n || !(q > 0 && q <= 10000) || !(p >= 0 && p <= 100000)) fail(400, "Check the materials: how many, what, and the price of each.");
    return { q, n, p, ...(m.about ? { about: true } : {}) };
  });
  return { address, place, buy, items: JSON.stringify(list), mats: JSON.stringify(M) };
}
const liveJob = async (env, id) => await one(env, "SELECT * FROM invite_jobs WHERE id = ? AND deleted_at IS NULL", ref(id)) || fail(404, "That job is gone.");
const liveBid = async (env, id) => await one(env, BID + " JOIN invite_jobs j ON j.id = b.job_id WHERE b.id = ? AND b.removed_at IS NULL AND j.deleted_at IS NULL", ref(id)) || fail(404, "That bid is gone.");

const notYes = async (env, id) => { const b = await liveBid(env, id); if (b.approval_id) fail(409, "This one is approved. Press Pick someone else first."); return b; };

// ---------- the desk ----------
async function picked(env, ids) {
  const want = [...new Set(ids.map(ref))]; if (want.length > 50) fail(400, "50 trades at most.");
  const T = await all(env, "SELECT id, name FROM invite_trades WHERE deleted_at IS NULL AND id IN (SELECT value FROM json_each(?))", JSON.stringify(want));
  if (T.length !== want.length) fail(404, "One of those trades isn't on your list any more. Load the page again.");
  return T;
}
async function invite(env, jobId, T) {
  if (T.length) await env.DB.batch(T.map((t) => env.DB.prepare("INSERT INTO invite_bids (job_id, trade_id, name, created_at) SELECT ?1, ?2, ?3, ?4 WHERE NOT EXISTS (SELECT 1 FROM invite_bids WHERE job_id = ?1 AND trade_id = ?2 AND removed_at IS NULL)").bind(jobId, t.id, t.name, nowIso())));
}
const LETTERS = "abcdefghijkmnpqrstuvwxyz23456789";   // 32 of them, so 24 letters is 120 bits: nobody guesses one
const newToken = () => [...crypto.getRandomValues(new Uint8Array(24))].map((x) => LETTERS[x % 32]).join("");
const endLinks = (env, where, id) => env.DB.prepare(`UPDATE invite_links SET ended_at = ? WHERE ended_at IS NULL AND ${where}`).bind(nowIso(), id);
const set = (env, sql, ...b) => env.DB.prepare("UPDATE invite_bids SET " + sql).bind(...b).run();

const acts = {
  async saveJob(env, user, d) {
    const v = await checkJob(env, d), was = d.id ? await liveJob(env, d.id) : null, T = await picked(env, Array.isArray(d.who) ? d.who : []);   // check everything first, then write
    let id;
    if (was) {
      const same = was.address === v.address && was.place === v.place && was.items === v.items && was.mats === v.mats && was.buy === v.buy;
      await env.DB.prepare("UPDATE invite_jobs SET address = ?, place = ?, buy = ?, items = ?, mats = ?, rev = rev + ? WHERE id = ?").bind(v.address, v.place, v.buy, v.items, v.mats, same ? 0 : 1, was.id).run();
      id = was.id;
    } else id = (await env.DB.prepare("INSERT INTO invite_jobs (owner_id, address, place, buy, items, mats, created_at) VALUES (?,?,?,?,?,?,?)").bind(user.id, v.address, v.place, v.buy, v.items, v.mats, nowIso()).run()).meta.last_row_id;
    await invite(env, id, T);
    return { id: String(id) };
  },
  async deleteJob(env, user, d) {
    const j = await liveJob(env, d.id);
    await env.DB.batch([env.DB.prepare("UPDATE invite_jobs SET deleted_at = ? WHERE id = ?").bind(nowIso(), j.id), endLinks(env, "bid_id IN (SELECT id FROM invite_bids WHERE job_id = ?)", j.id)]);
  },
  async note(env, user, d) { const j = await liveJob(env, d.id); await env.DB.prepare("UPDATE invite_jobs SET note = ? WHERE id = ?").bind(clean(d.text, 4000), j.id).run(); },
  async saveTrade(env, user, d) {
    const name = clean(d.name, 80), contact = clean(d.contact, 120); if (!name) fail(400, "Put a name in.");
    if (!d.id) return { id: String((await env.DB.prepare("INSERT INTO invite_trades (name, contact, created_at) VALUES (?,?,?)").bind(name, contact, nowIso()).run()).meta.last_row_id) };
    const r = await env.DB.prepare("UPDATE invite_trades SET name = ?, contact = ? WHERE id = ? AND deleted_at IS NULL").bind(name, contact, ref(d.id)).run();
    if (!r.meta.changes) fail(404, "That trade isn't on your list.");
    await set(env, "name = ? WHERE trade_id = ? AND signature_id IS NULL AND removed_at IS NULL", name, ref(d.id));
    return { id: String(d.id) };
  },
  async dropTrade(env, user, d) { await env.DB.prepare("UPDATE invite_trades SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL").bind(nowIso(), ref(d.id)).run(); },
  async invite(env, user, d) { const j = await liveJob(env, d.job); await invite(env, j.id, await picked(env, [d.trade])); },
  // a fresh link every time it is asked for: only a hash is kept, so an old one can't be shown again. The old ones keep working.
  async link(env, user, d, req) {
    const b = await liveBid(env, d.id), token = newToken();
    await env.DB.prepare("INSERT INTO invite_links (token_hash, bid_id, created_at) VALUES (?,?,?)").bind(await sha256(token), b.id, nowIso()).run();
    return { link: `${siteUrl(env, req)}/b/${token}` };
  },
  async mark(env, user, d) { const b = await liveBid(env, d.id); await set(env, (d.what === "told" ? "told_at" : "sent_at") + " = ? WHERE id = ?", nowIso(), b.id); },
  async ask(env, user, d) {
    const b = await liveBid(env, d.id), t = clean(d.text, 1000); if (!t) fail(400, "Write your note first.");
    if (b.approval_id) fail(409, "This one is already approved.");
    await set(env, "ask = ?, ask_at = ? WHERE id = ?", t, nowIso(), b.id);
  },
  async pass(env, user, d) {
    const b = await liveBid(env, d.id); if (d.on && b.approval_id) fail(409, "This one is already approved.");
    await set(env, "passed_at = ? WHERE id = ? AND approval_id IS NULL", d.on ? nowIso() : null, b.id);
  },
  async approve(env, user, d, req) {
    const b = await liveBid(env, d.id), name = clean(d.name, 80); if (!name) fail(400, "Put your name in.");
    const strokes = checkStrokes(d.sig), at = nowIso();
    if (b.approval_id) fail(409, "This one is already approved.");
    if (!b.signature_id || b.passed_at || ms(b.signed_at) !== Number(d.signedAt)) fail(409, "This bid just changed. Close this and look again.");
    let r;
    try {
      r = await env.DB.batch([
        env.DB.prepare("INSERT INTO invite_signatures (bid_id, party, answers_id, name, strokes, user_id, ip, user_agent, signed_at) SELECT id, 'owner', signature_id, ?, ?, ?, ?, ?, ? FROM invite_bids WHERE id = ? AND signature_id = ? AND approval_id IS NULL AND passed_at IS NULL AND removed_at IS NULL").bind(name, strokes, user.id, ip(req), clean(req.headers.get("user-agent"), 300), at, b.id, b.signature_id),
        env.DB.prepare("UPDATE invite_bids SET approval_id = (SELECT id FROM invite_signatures WHERE bid_id = ?1 AND party = 'owner' AND signed_at = ?2 ORDER BY id DESC LIMIT 1), told_at = NULL WHERE id = ?1 AND signature_id = ?3 AND approval_id IS NULL AND passed_at IS NULL AND removed_at IS NULL").bind(b.id, at, b.signature_id),
      ]);
    } catch (e) { if (/UNIQUE/i.test(String(e && e.message))) fail(409, "Another trade already has this job. Take that approval back first."); throw e; }
    if (!r[1].meta.changes) fail(409, "This bid just changed. Close this and look again.");
  },
  async unapprove(env, user, d) { const b = await liveBid(env, d.id); await set(env, "approval_id = NULL, told_at = NULL WHERE id = ?", b.id); },
  async clear(env, user, d) { const b = await notYes(env, d.id); await set(env, "sent_at = NULL, opened_at = NULL, told_at = NULL, passed_at = NULL, ask = NULL, ask_at = NULL, signature_id = NULL, approval_id = NULL WHERE id = ? AND approval_id IS NULL", b.id); },
  async remove(env, user, d) {
    const b = await notYes(env, d.id);
    await env.DB.batch([env.DB.prepare("UPDATE invite_bids SET removed_at = ? WHERE id = ? AND approval_id IS NULL").bind(nowIso(), b.id), endLinks(env, "bid_id = (SELECT id FROM invite_bids WHERE id = ? AND removed_at IS NOT NULL)", b.id)]);
  },
};
const LOGGED = new Set(["saveJob", "deleteJob", "link", "approve", "unapprove", "clear", "remove", "pass"]);

/** /desk/bids and below. The caller has already checked for an admin on the page itself; the rest answers in JSON. */
export async function desk(req, env, user, p) {
  const M = req.method;
  if (p === "/desk/bids" && M === "GET") return shell("desk");
  try {
    if (!user || user.role !== "admin") fail(401, "You've been signed out. Sign in again.");
    if (p === "/desk/bids/state" && M === "GET") return reply(await deskState(env, user));
    if (p === "/desk/bids/photo" && M === "POST") return reply(await addPhoto(req, env, user));
    if (p === "/desk/bids/do" && M === "POST") {
      const d = await body(req);
      if (!Object.hasOwn(acts, d.act)) fail(404, "That isn't there any more.");
      const out = await acts[d.act](env, user, d, req) || {};
      if (LOGGED.has(d.act)) await audit(env, user, null, "invite_" + d.act, String(d.id || out.id || ""), req);
      return reply({ ...out, state: await deskState(env, user) });
    }
    fail(404, "That isn't there any more.");
  } catch (e) { return oops(e); }
}
async function addPhoto(req, env, user) {
  if (req.headers.get("content-type") !== "image/jpeg") fail(400, "Photos only.");
  const a = new Uint8Array(await req.arrayBuffer());
  if (a.length > MAX_BYTES) fail(413, "That photo is too big.");
  if (a[0] !== 0xff || a[1] !== 0xd8) fail(400, "Photos only.");
  let s = ""; for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000));
  const r = await env.DB.prepare("INSERT INTO files (user_id, kind, mime, bytes, data) VALUES (?,'invite','image/jpeg',?,?)").bind(user.id, a.length, btoa(s)).run();
  return { id: String(r.meta.last_row_id) };
}
function oops(e) {
  if (e && e.status) return reply({ error: e.message }, e.status);
  console.log("invited bids failed", e && e.message);
  return reply({ error: "Something went wrong. Please try again." }, 500);
}

// ---------- the trade ----------
export const TRADE_PATH = /^\/b\/([a-z0-9]{24})(?:\/(view|opened|sign|photo\/(\d+)))?$/;

/** Everything under a private link. The link is the only key: it opens one bid and nothing else. */
export async function trade(req, env, user, m) {
  const [, token, sub, photo] = m, M = req.method;
  if (!sub) return M === "GET" ? shell("trade") : reply({ error: "Not here." }, 405);
  try {
    const b = await one(env, BID + " JOIN invite_links l ON l.bid_id = b.id JOIN invite_jobs j ON j.id = b.job_id WHERE l.token_hash = ? AND l.ended_at IS NULL AND b.removed_at IS NULL AND j.deleted_at IS NULL", await sha256(token));
    if (!b) fail(404, "This link isn't working.");
    const j = await one(env, "SELECT * FROM invite_jobs WHERE id = ?", b.job_id);
    if (sub === "view" && M === "GET") return reply(tradeView(j, b, await sender(env, j.owner_id)));
    if (photo && M === "GET") return await tradePhoto(env, j, b, Number(photo));
    if (sub === "opened" && M === "POST") {   // sent by the page, so a phone's link preview doesn't count, and neither does the desk looking
      if (!user || user.role !== "admin") await set(env, "opened_at = COALESCE(opened_at, ?) WHERE id = ?", nowIso(), b.id);
      return reply({});
    }
    if (sub === "sign" && M === "POST") {
      if (user && user.role === "admin") fail(403, "You're signed in to the desk here, so you can't sign for a trade. To try it, open the link in a private window.");
      await rateLimit(env, req, "invite_sign", 20, 60);
      await sign(req, env, j, b);
      const now = await one(env, BID + " WHERE b.id = ?", b.id);
      return reply(tradeView(j, now, await sender(env, j.owner_id)));
    }
    fail(405, "Not here.");
  } catch (e) { return oops(e); }
}
async function tradePhoto(env, j, b, id) {
  const mine = [...items(j), ...(b.paper ? JSON.parse(b.paper).items : [])].some((i) => i.photo === String(id));   // only this job's photos
  const f = mine && await one(env, "SELECT mime, data FROM files WHERE id = ? AND kind = 'invite'", id);
  if (!f) fail(404, "Not found.");
  return new Response(Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0)), { headers: { ...PRIVATE, "content-type": f.mime, "cache-control": "private, max-age=86400" } });
}
async function sign(req, env, j, b) {
  const d = await body(req);
  if (b.approval_id) fail(409, "This bid is already approved, so it can't change here. Call us.");
  if (b.passed_at) fail(409, "This job went another way.");
  if (Number(d.rev) !== j.rev) fail(409, "The job changed while you were on it. Have another look, then sign again.");
  const cents = Math.round(Number(d.price) * 100), name = clean(d.signer, 80);
  if (!(cents > 0 && cents <= 100_000_000)) fail(400, "Put your price in, just the number.");
  if (!realDay(d.start) || !realDay(d.finish)) fail(400, "Pick both days.");
  if (d.finish < d.start) fail(400, "Your finish day is before your start day.");
  if (d.start < todayHere()) fail(400, "Your start day has passed.");
  if (!name) fail(400, "Put your name in.");
  const strokes = checkStrokes(d.sig);
  // the server writes down what was signed, from its own copy of the job, so nobody can sign something they weren't shown
  const paper = JSON.stringify({ address: j.address, place: j.place || "", buy: j.buy, items: items(j), mats: mats(j) }), at = nowIso();
  const r = await env.DB.batch([
    env.DB.prepare("INSERT INTO invite_signatures (bid_id, party, name, strokes, price_cents, start_on, finish_on, job_rev, paper, paper_sha256, ip, user_agent, signed_at) SELECT id, 'trade', ?,?,?,?,?,?,?,?,?,?,? FROM invite_bids WHERE id = ? AND approval_id IS NULL AND passed_at IS NULL AND removed_at IS NULL AND EXISTS (SELECT 1 FROM invite_jobs WHERE id = job_id AND rev = ? AND deleted_at IS NULL)")
      .bind(name, strokes, cents, d.start, d.finish, j.rev, paper, await sha256(JSON.stringify([paper, cents, d.start, d.finish, name, strokes, at])), ip(req), clean(req.headers.get("user-agent"), 300), at, b.id, j.rev),
    env.DB.prepare("UPDATE invite_bids SET signature_id = (SELECT id FROM invite_signatures WHERE bid_id = ?1 AND party = 'trade' AND signed_at = ?2 ORDER BY id DESC LIMIT 1), opened_at = COALESCE(opened_at, ?2) WHERE id = ?1 AND approval_id IS NULL AND passed_at IS NULL AND removed_at IS NULL AND EXISTS (SELECT 1 FROM invite_signatures WHERE bid_id = ?1 AND party = 'trade' AND signed_at = ?2)").bind(b.id, at),
  ]);
  if (!r[1].meta.changes) fail(409, "This job just changed. Load the page again.");
  await audit(env, null, null, "invite_sign", String(b.id), req);
  await notifyDesk(env, `${b.name} sent a signed bid for ${j.address.split(",")[0]}: $${(cents / 100).toLocaleString("en-CA")}.`, `/desk/bids#job-${j.id}`);
}
