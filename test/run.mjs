// The Door Men checks. Real src/worker.js in Node, in-memory SQLite standing in for D1 (every migration and seed run
// twice), fake Stripe and fake Claude. No network.   Run: node --no-warnings test/run.mjs   (Node 22+)
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const imp = (f) => import(pathToFileURL(path.join(root, "src", f)).href);
const { handle } = await imp("worker.js");
const { jobFee, splitFee, payout, changeFee } = await imp("fees.js");
const { agreementText } = await imp("agreement.js");
const { change } = await imp("desk.js");

let passed = 0;
const failures = [];
const check = async (name, fn) => {
  try { await fn(); passed++; console.log("  ok  " + name); }
  catch (e) { failures.push(name); console.log("  FAIL " + name + "\n       " + (e && e.stack || e).toString().split("\n").slice(0, 8).join("\n       ")); }
};

// ---------- D1 on node:sqlite ----------
function makeD1(seeds = ["demo.sql"]) {
  const db = new DatabaseSync(":memory:");
  const files = [...readdirSync(path.join(root, "migrations")).sort().map((f) => path.join(root, "migrations", f)), ...seeds.map((f) => path.join(root, "seed", f))];
  for (const f of files) { const sql = readFileSync(f, "utf8"); db.exec(sql); db.exec(sql); }   // safe to run twice
  const fix = (v) => (v === undefined ? null : typeof v === "boolean" ? (v ? 1 : 0) : v);
  const stmt = (sql, params = []) => ({
    bind: (...p) => stmt(sql, p.map(fix)),
    runSync: () => ({ success: true, meta: { changes: Number(db.prepare(sql).run(...params).changes) } }),
    first: async () => db.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...params) }),
    run: async () => { const r = db.prepare(sql).run(...params); return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; },
  });
  return { raw: db, prepare: (sql) => stmt(sql), batch: async (list) => {
    db.exec("BEGIN");
    try { const out = list.map((s) => s.runSync()); db.exec("COMMIT"); return out; } catch (e) { db.exec("ROLLBACK"); throw e; }
  } };
}

// ---------- fake Stripe and Claude ----------
const calls = [];
globalThis.claudeReply = null;
globalThis.fetch = async (url, init = {}) => {
  url = String(url);
  if (url === "https://api.anthropic.com/v1/messages") {
    calls.push({ url, body: JSON.parse(init.body), headers: init.headers });
    if (!globalThis.claudeReply) return new Response("down", { status: 529 });
    return Response.json({ content: [{ type: "text", text: globalThis.claudeReply }] });
  }
  if (!url.startsWith("https://api.stripe.com/")) throw new Error("Unexpected network call in test: " + url);
  const body = init.body ? Object.fromEntries(new URLSearchParams(String(init.body))) : {};
  calls.push({ url, method: init.method, headers: init.headers, body });
  if (url.endsWith("/v1/checkout/sessions")) return Response.json({ id: "cs_test_" + calls.length, url: "https://checkout.stripe.com/c/pay/cs_test_" + calls.length });
  if (url.endsWith("/v1/transfers")) return Response.json({ id: "tr_test_" + calls.length });
  if (url.endsWith("/v1/refunds")) return Response.json({ id: "re_test_" + calls.length });
  if (url.includes("/v1/payment_intents/")) return Response.json({ id: url.split("/").pop(), latest_charge: "ch_test_9" });
  if (url.endsWith("/v1/accounts")) return Response.json({ id: "acct_test_new" });
  if (url.endsWith("/v1/account_links")) return Response.json({ url: "https://connect.stripe.com/setup/s/test" });
  return Response.json({ error: { code: "unknown" } }, { status: 400 });
};

const DB = makeD1();
const baseEnv = { DB, SITE_URL: "https://doormen.test", PAYMENTS: "simulated", ALLOW_SIMULATED_PAYMENTS: "yes" };
let env = baseEnv;

// ---------- a tiny browser ----------
function browser() {
  const jar = {};
  const req = async (method, p, data, { multipart = false, ip } = {}) => {
    const headers = { origin: "https://doormen.test", "user-agent": "test" };
    if (ip) headers["cf-connecting-ip"] = ip;
    const ck = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join("; ");
    if (ck) headers.cookie = ck;
    let body;
    if (data && multipart) { body = new FormData(); for (const [k, v] of Object.entries(data)) for (const x of [].concat(v)) body.append(k, x); }
    else if (data) { headers["content-type"] = "application/x-www-form-urlencoded"; const u = new URLSearchParams(); for (const [k, v] of Object.entries(data)) for (const x of [].concat(v)) u.append(k, x); body = u.toString(); }
    const r = await handle(new Request("https://doormen.test" + p, { method, headers, body }), env, {});
    const sc = r.headers.get("set-cookie");
    if (sc) { const [kv] = sc.split(";"); const [k, v] = kv.split("="); if (/Max-Age=0/.test(sc)) delete jar[k]; else jar[k] = v; }
    r.text_ = await r.text();
    return r;
  };
  const rawPost = async (p, body, type, ip) => {
    const headers = { origin: "https://doormen.test", "content-type": type, cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join("; "), ...(ip ? { "cf-connecting-ip": ip } : {}) };
    const r = await handle(new Request("https://doormen.test" + p, { method: "POST", headers, body }), env, {}); r.text_ = await r.text(); return r;
  };
  return { get: (p) => req("GET", p), post: (p, d, o) => req("POST", p, d, o), json: (p, d, ip) => rawPost(p, JSON.stringify(d), "application/json", ip), jpeg: (p) => rawPost(p, new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 0xff, 0xd9]), "image/jpeg"), jar };
}
const as = async (email) => { const b = browser(); const r = await b.post("/signin", { email, password: "Demo-pass-2026" }); assert.equal(r.status, 303, "sign in " + email); return b; };
const jpeg = () => new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 0xff, 0xd9])], "p.jpg", { type: "image/jpeg" });
const q1 = (sql, ...b) => DB.raw.prepare(sql).get(...b);

console.log("fees");
await check("tiers: 5% to $5k, 3% to $50k, 1.5% above", () => {
  assert.equal(jobFee(0), 0);
  assert.equal(jobFee(100000), 5000);
  assert.equal(jobFee(500000), 25000);
  assert.equal(jobFee(2840000), 25000 + 70200);
  assert.equal(jobFee(10000000), 25000 + 135000 + 75000);
});
await check("the fee split over stages always adds up", () => {
  for (const a of [[228000, 342000, 114000], [1, 1, 1], [980000, 1160000, 700000], [333, 333, 334], [99999999]]) {
    const s = splitFee(a); assert.equal(s.reduce((x, y) => x + y, 0), jobFee(a.reduce((x, y) => x + y, 0)));
  }
});
await check("payout and GST on the fee", () => {
  assert.deepEqual(payout(100000, 5000), { amount: 100000, fee: 5000, feeGst: 0, toContractor: 95000 });
  assert.equal(payout(100000, 5000, { gst: true }).toContractor, 94750);
});
await check("change orders pay the fee on the new total only", () => {
  assert.equal(changeFee(400000, 200000), jobFee(600000) - jobFee(400000));
  assert.equal(changeFee(400000, -100000), 0);
});
await check("seed is safe to run twice and fees in it match fees.js", () => {
  const ms = DB.raw.prepare("SELECT amount_cents, fee_cents FROM milestones WHERE job_id = 2 ORDER BY seq").all();
  assert.deepEqual(ms.map((m) => m.fee_cents), splitFee(ms.map((m) => m.amount_cents)));
});

console.log("accounts and access");
const pat = await as("pat@example.test");
const dana = await as("dana@example.test");
const marco = await as("marco@example.test");
const jess = await as("jess@example.test");
const office = await as("office@doormen.test");
const sam = await as("sam@example.test");
await check("start page and sign-up pages load", async () => {
  const b = browser();
  for (const p of ["/", "/for-trades", "/how", "/privacy", "/signup?as=contractor", "/signin"]) assert.equal((await b.get(p)).status, 200, p);
});
await check("signed-out visitors are sent to sign in", async () => { const r = await browser().get("/jobs/1"); assert.equal(r.status, 303); assert.match(r.headers.get("location"), /^\/signin/); });
await check("wrong password is refused", async () => { const r = await browser().post("/signin", { email: "pat@example.test", password: "nope-nope-1" }); assert.match(r.text_, /That email and password/); });
await check("after signing in, next only ever opens a page on this site", async () => {
  const go = async (next, email = "pat@example.test") => (await browser().post("/signin", { email, password: "Demo-pass-2026", next })).headers.get("location");
  for (const ok of ["/jobs/1", "/jobs/new", "/work?trade=Painting&x=1", "/"]) assert.equal(await go(ok), ok);
  for (const bad of ["//example", "//example/jobs", "///example", "/\\example", "\\\\example", "/jobs\\1", "/\t/example", "/\n/example", "/jobs/1\n", "https://example.test/", "javascript:1", "jobs", ""]) assert.equal(await go(bad), "/my", JSON.stringify(bad));
  assert.equal(await go("//example", "office@doormen.test"), "/desk");
});
await check("ten wrong passwords pause that account's sign-in for 15 minutes, and only that account's", async () => {
  const tryIt = (email, password, ip) => browser().post("/signin", { email, password }, { ip });
  for (const email of ["office@doormen.test", "sam@example.test", "nobody@example.test"]) {
    for (let i = 0; i < 9; i++) await tryIt(email, "nope-nope-" + i, `10.1.${i}.1`);
    assert.match((await tryIt(email, "nope-nope-9", "10.1.9.1")).text_, /That email and password/, "the tenth is still just wrong");
    const r = await tryIt(email, "Demo-pass-2026", "10.1.99.1");
    assert.equal(r.status, 200); assert.match(r.text_, /Sign-in is paused for 15 minutes/); assert.equal(r.headers.get("set-cookie"), null);
  }
  assert.equal((await tryIt("pat@example.test", "Demo-pass-2026", "10.1.99.2")).status, 303, "other accounts are fine");
  assert.equal((await office.get("/desk")).status, 200, "people already signed in stay signed in");
  assert.equal(q1("SELECT COUNT(*) n FROM audit_log WHERE action LIKE 'signin%' AND detail LIKE '%@%'").n, 0, "no emails in the log");
  DB.raw.exec("UPDATE audit_log SET created_at = datetime('now', '-16 minutes') WHERE action = 'signin_account_fail'");
  assert.equal((await tryIt("office@doormen.test", "Demo-pass-2026", "10.1.99.3")).status, 303, "and it opens again by itself");
});
await check("forms from another site are blocked", async () => {
  const r = await handle(new Request("https://doormen.test/jobs", { method: "POST", headers: { origin: "https://evil.test" } }), env, {});
  assert.equal(r.status, 403);
});
await check("a new customer signs up", async () => {
  const b = browser();
  const r = await b.post("/signup", { as: "customer", name: "Lee New", email: "lee@example.test", password: "Long-enough-1", terms: "on", customer_kind: "home" });
  assert.equal(r.status, 303); assert.equal(r.headers.get("location"), "/jobs/new");
});
await check("a new contractor applies and lands on their profile", async () => {
  const b = browser();
  const r = await b.post("/signup", { as: "contractor", name: "Ray Roof", business: "Ray Roofing", email: "ray@example.test", password: "Long-enough-1", terms: "on", trades: ["Roofing"] });
  assert.equal(r.status, 303);
  assert.equal(q1("SELECT c.status FROM contractors c JOIN users u ON u.id = c.user_id WHERE u.email = 'ray@example.test'").status, "applied");
  assert.match((await b.get("/profile?welcome=1")).text_, /Send the three checks/);
});
await check("contractors can't open the desk; customers can't open the job board", async () => {
  assert.equal((await dana.get("/desk")).status, 403);
  assert.equal((await pat.get("/work")).status, 403);
  assert.equal((await office.get("/desk")).status, 200);
});

console.log("posting, bidding, choosing");
let jobId;
await check("a customer posts a job with phone photos", async () => {
  const r = await pat.post("/jobs", { title: "Replace back fence", trade: "Fencing and decks", description: "60 ft of rotten cedar fence along the back lane.", area: "Glenora, Edmonton", address: "10101 Secret St NW", budget: "$5,000 to $15,000", timing: "Within a month", days: "7", photos: [jpeg(), jpeg()] }, { multipart: true });
  assert.equal(r.status, 303);
  jobId = Number(r.headers.get("location").match(/\/jobs\/(\d+)/)[1]);
  assert.equal(q1("SELECT COUNT(*) n FROM files WHERE job_id = ? AND kind = 'photo'", jobId).n, 2);
});
await check("files that aren't photos or PDFs are refused", async () => {
  const r = await pat.post("/jobs", { title: "x", trade: "Other", description: "x", area: "x", photos: [new File(["<script>"], "a.html", { type: "text/html" })] }, { multipart: true });
  assert.match(r.text_, /Photos \(JPG, PNG, HEIC\) or PDF only/);
});
await check("Marco adds fencing; vetted contractors in the trade see it, without the street address", async () => {
  DB.raw.prepare("UPDATE contractors SET trades = trades || ',Fencing and decks' WHERE user_id IN (10,11)").run();
  const board = await marco.get("/work");
  assert.match(board.text_, /Replace back fence/);
  const page = await marco.get("/jobs/" + jobId);
  assert.equal(page.status, 200);
  assert.doesNotMatch(page.text_, /Secret St/);
  assert.doesNotMatch(page.text_, /780-555-0142/);
});
await check("a contractor not yet vetted can't bid", async () => {
  const r = await jess.post(`/jobs/${jobId}/bid`, { scope: "x", t0: "All", a0: "100" });
  assert.ok(r.status === 403, "got " + r.status);
});
await check("another customer can't see the job or its photos", async () => {
  assert.equal((await sam.get("/jobs/" + jobId)).status, 404);
  const f = q1("SELECT id FROM files WHERE job_id = ?", jobId);
  assert.equal((await sam.get("/files/" + f.id)).status, 404);
  assert.equal((await marco.get("/files/" + f.id)).status, 200);
});
await check("two contractors bid in stages; a stage needs a name and an amount", async () => {
  const bad = await dana.post(`/jobs/${jobId}/bid`, { scope: "Fence", t0: "Posts", a0: "" });
  assert.match(bad.text_, /needs both a name and an amount/);
  assert.equal((await dana.post(`/jobs/${jobId}/bid`, { scope: "New cedar fence, 6 ft, concrete posts.", t0: "Posts and concrete", a0: "2,400", t1: "Panels and gate", a1: "4100.50" })).status, 303);
  assert.equal((await marco.post(`/jobs/${jobId}/bid`, { scope: "Pressure-treated fence.", t0: "All of it", a0: "5800" })).status, 303);
  assert.equal(q1("SELECT total_cents FROM bids WHERE job_id = ? AND contractor_id = 10", jobId).total_cents, 650050);
});
await check("a contractor can change their bid until the customer chooses", async () => {
  await marco.post(`/jobs/${jobId}/bid`, { scope: "Pressure-treated fence, stained.", t0: "Build", a0: "4000", t1: "Stain", a1: "1500" });
  assert.equal(q1("SELECT total_cents FROM bids WHERE job_id = ? AND contractor_id = 11", jobId).total_cents, 550000);
  assert.equal(q1("SELECT COUNT(*) n FROM bids WHERE job_id = ?", jobId).n, 2);
});
await check("the customer compares bids with badges and reviews; contractors can't see each other's bids", async () => {
  const r = await pat.get("/jobs/" + jobId);
  assert.match(r.text_, /Northside Tile Co\./); assert.match(r.text_, /Marco Builds Ltd\./);
  assert.match(r.text_, /Door Men verified/); assert.match(r.text_, /★ 5/); assert.match(r.text_, /Lowest price/);
  const m = await marco.get("/jobs/" + jobId);
  assert.doesNotMatch(m.text_, /Northside Tile/);
});
let bidId;
await check("choosing a bid declines the rest, sets up the stages and writes the agreement", async () => {
  bidId = q1("SELECT id FROM bids WHERE job_id = ? AND contractor_id = 10", jobId).id;
  const r = await pat.post(`/jobs/${jobId}/award`, { bid: bidId });
  assert.equal(r.status, 303);
  assert.equal(q1("SELECT status FROM jobs WHERE id = ?", jobId).status, "awarded");
  assert.equal(q1("SELECT status FROM bids WHERE job_id = ? AND contractor_id = 11", jobId).status, "declined");
  const ms = DB.raw.prepare("SELECT * FROM milestones WHERE job_id = ? ORDER BY seq").all(jobId);
  assert.deepEqual(ms.map((m) => m.amount_cents), [240000, 410050]);
  assert.equal(ms.reduce((s, m) => s + m.fee_cents, 0), jobFee(650050));
  const a = q1("SELECT * FROM agreements WHERE job_id = ?", jobId);
  assert.match(a.body, /neutral facilitator/); assert.match(a.body, /10101 Secret St NW/); assert.match(a.body, /change ticket/);
  assert.equal((await pat.post(`/jobs/${jobId}/award`, { bid: bidId })).status, 400, "only once");
});
await check("the losing contractor loses access; the winner now sees the address", async () => {
  assert.equal((await marco.get("/jobs/" + jobId)).status, 404);
  assert.match((await dana.get("/jobs/" + jobId)).text_, /10101 Secret St NW/);
});

console.log("signing");
await check("agreement text names both sides, the stages and the record rule", () => {
  const t = agreementText({ job: { ref: "DM-X", title: "T", address: "A", area: "B" }, customer: { name: "C", email: "c@x" }, contractor: { business: "K Co", name: "K", email: "k@x" }, bid: { scope: "S", total_cents: 1000 }, stages: [{ seq: 1, title: "One", amount_cents: 1000 }], date: "2026-12-01" });
  assert.match(t, /Stage 1: One  \$10\n/); assert.match(t, /Messages, photos and tickets in the app are the record/);
  assert.match(t, /approved and released automatically after 7 days/);
});
await check("signing needs the exact text and a typed full name; the account is recorded with it", async () => {
  const a = q1("SELECT * FROM agreements WHERE job_id = ?", jobId);
  assert.match((await pat.post(`/jobs/${jobId}/sign`, { sha: a.body_sha256, typed: "-", agree: "on" })).text_, /Type your full name/);
  const stale = await pat.post(`/jobs/${jobId}/sign`, { sha: "wrong", typed: "Pat Q. Homeowner", agree: "on" });
  assert.match(stale.text_, /agreement changed/); assert.match(stale.text_, /value="Pat Q\. Homeowner"/, "the typed name stays");
  assert.equal((await pat.post(`/jobs/${jobId}/sign`, { sha: a.body_sha256, typed: "Patricia Q. Homeowner", agree: "on" })).status, 303);
  assert.match((await pat.get("/jobs/" + jobId)).text_, /signed by Patricia Q\. Homeowner \(account: Pat Homeowner\)/);
  assert.equal(q1("SELECT COUNT(*) n FROM notifications WHERE user_id = 10 AND text LIKE 'The customer signed%'").n, 1, "the contractor hears about it");
  assert.equal(q1("SELECT status FROM jobs WHERE id = ?", jobId).status, "awarded");
  assert.equal((await pat.post(`/stages/${q1("SELECT id FROM milestones WHERE job_id = ? AND seq = 1", jobId).id}/fund`, {})).status, 400, "can't fund before both sign");
  await dana.post(`/jobs/${jobId}/sign`, { sha: a.body_sha256, typed: "Dana Tiler", agree: "on" });
  assert.equal(q1("SELECT status FROM jobs WHERE id = ?", jobId).status, "active");
  const s = DB.raw.prepare("SELECT * FROM signatures WHERE agreement_id = ?").all(a.id);
  assert.equal(s.length, 2); assert.ok(s.every((x) => x.body_sha256 === a.body_sha256 && x.user_agent === "test"));
});

console.log("money per stage (test payments)");
const stage = (seq, j = jobId) => q1("SELECT * FROM milestones WHERE job_id = ? AND seq = ?", j, seq);
await check("stages are funded one at a time, in order", async () => {
  assert.equal((await pat.post(`/stages/${stage(2).id}/fund`, {})).status, 400);
  const r = await pat.post(`/stages/${stage(1).id}/fund`, {});
  assert.equal(r.headers.get("location"), `/pay/${stage(1).id}`);
  assert.equal((await pat.post(`/pay/${stage(1).id}`, {})).status, 303);
  assert.equal(stage(1).status, "funded");
});
await check("only the contractor marks a stage done, and only with a photo", async () => {
  assert.equal((await pat.post(`/stages/${stage(1).id}/done`, { photos: [jpeg()] }, { multipart: true })).status, 403);
  assert.match((await dana.post(`/stages/${stage(1).id}/done`, { note: "Posts set" }, { multipart: true })).text_, /at least one photo/);
  assert.equal((await dana.post(`/stages/${stage(1).id}/done`, { note: "Posts set", photos: [jpeg()] }, { multipart: true })).status, 303);
  assert.equal(stage(1).status, "submitted");
});
await check("the contractor can't approve their own stage", async () => {
  assert.equal((await dana.post(`/stages/${stage(1).id}/approve`, {})).status, 403);
});
await check("the customer approves; the contractor's part is released minus the fee", async () => {
  await pat.post(`/stages/${stage(1).id}/approve`, {});
  const s = stage(1);
  assert.equal(s.status, "released"); assert.equal(s.transfer_id, "tr_simulated_" + s.id);
  assert.match((await dana.get("/jobs/" + jobId)).text_, /contractor receives/);
  assert.doesNotMatch((await pat.get("/jobs/" + jobId)).text_, /contractor receives/);
});

console.log("tickets");
let tId;
await check("a ticket on a funded stage holds its money and gets a starter draft without Claude", async () => {
  await pat.post(`/stages/${stage(2).id}/fund`, {}); await pat.post(`/pay/${stage(2).id}`, {});
  const r = await dana.post(`/jobs/${jobId}/tickets`, { kind: "scope_change", stage: String(stage(2).id), summary: "Two posts hit an old concrete footing.", ask: "Add $300 to core it out.", change: "300", photos: [jpeg()] }, { multipart: true });
  assert.equal(r.status, 303);
  tId = Number(r.headers.get("location").split("/").pop());
  assert.equal(stage(2).status, "disputed");
  const t = q1("SELECT * FROM tickets WHERE id = ?", tId);
  assert.equal(t.status, "drafted"); assert.equal(t.draft_by, "template"); assert.equal(t.resolution_cents, 30000);
});
await check("nobody but the desk sees the draft before it's approved", async () => {
  assert.doesNotMatch((await pat.get("/tickets/" + tId)).text_, /Proposed: add/);
  assert.match((await office.get("/tickets/" + tId)).text_, /Approve and send to both sides/);
  assert.match((await office.get("/desk/tickets")).text_, /waiting for you/);
  assert.equal((await pat.post(`/tickets/${tId}/send`, { resolution: "x", cents: "0" })).status, 403);
  assert.equal((await dana.post(`/stages/${stage(2).id}/approve`, {})).status, 403);
  assert.equal((await pat.post(`/stages/${stage(2).id}/approve`, {})).status, 400, "held while the ticket is open");
});
await check("Claude drafts when connected, and the price line is read", async () => {
  env = { ...baseEnv, ANTHROPIC_API_KEY: "sk-ant-test" };
  globalThis.claudeReply = "Core out the old footing and add a change order.\nPRICE_CHANGE: 275";
  await office.post(`/tickets/${tId}/redraft`, {});
  const t = q1("SELECT * FROM tickets WHERE id = ?", tId);
  assert.equal(t.draft_by, "claude"); assert.equal(t.resolution_cents, 27500); assert.doesNotMatch(t.draft, /PRICE_CHANGE/);
  const call = calls.filter((c) => c.url.includes("anthropic")).pop();
  assert.match(call.body.system, /neutral facilitator/); assert.match(call.body.messages[0].content, /old concrete footing/);
  globalThis.claudeReply = null;
  await office.post(`/tickets/${tId}/redraft`, {});
  assert.equal(q1("SELECT draft_by FROM tickets WHERE id = ?", tId).draft_by, "template", "falls back if Claude is down");
  env = baseEnv;
});
await check("the desk approves; a decline sends it back; both accepting adds a change-order stage", async () => {
  await office.post(`/tickets/${tId}/send`, { resolution: "Core out the footing. Add $275 as a change order.", cents: "275" });
  assert.equal(q1("SELECT status FROM tickets WHERE id = ?", tId).status, "sent");
  await pat.post(`/tickets/${tId}/answer`, { answer: "decline", note: "Too much" });
  assert.equal(q1("SELECT status FROM tickets WHERE id = ?", tId).status, "declined");
  await office.post(`/tickets/${tId}/send`, { resolution: "Core out the footing. Add $250 as a change order.", cents: "250" });
  await pat.post(`/tickets/${tId}/answer`, { answer: "accept" });
  await dana.post(`/tickets/${tId}/answer`, { answer: "accept" });
  assert.equal(q1("SELECT status FROM tickets WHERE id = ?", tId).status, "agreed");
  const co = stage(3);
  assert.equal(co.amount_cents, 25000); assert.equal(co.change_ticket_id, tId); assert.equal(co.fee_cents, changeFee(650050, 25000));
  assert.equal(stage(2).status, "funded", "held stage goes back to funded");
});

console.log("finishing and closing the loop");
await check("all stages paid makes the job complete; both reviews close the loop", async () => {
  await dana.post(`/stages/${stage(2).id}/done`, { photos: [jpeg()] }, { multipart: true });
  await pat.post(`/stages/${stage(2).id}/approve`, {});
  await pat.post(`/stages/${stage(3).id}/fund`, {}); await pat.post(`/pay/${stage(3).id}`, {});
  await dana.post(`/stages/${stage(3).id}/done`, { photos: [jpeg()] }, { multipart: true });
  await pat.post(`/stages/${stage(3).id}/approve`, {});
  assert.equal(q1("SELECT status FROM jobs WHERE id = ?", jobId).status, "complete");
  await pat.post(`/jobs/${jobId}/review`, { stars: "4", on_time: "on", body: "Good fence." });
  assert.equal(q1("SELECT status FROM jobs WHERE id = ?", jobId).status, "complete");
  await dana.post(`/jobs/${jobId}/review`, { stars: "5" });
  assert.equal(q1("SELECT status FROM jobs WHERE id = ?", jobId).status, "closed");
});

console.log("the loop and contacts");
await check("private lines stay private", async () => {
  await sam.post("/jobs/2/messages", { ch: "customer", body: "Just between us and the office." });
  assert.match((await office.get("/jobs/2?ch=customer")).text_, /Just between us/);
  assert.doesNotMatch((await marco.get("/jobs/2?ch=customer")).text_, /Just between us/);
  await marco.post("/jobs/2/messages", { ch: "customer", body: "Sneaky" });
  assert.equal(q1("SELECT channel FROM messages WHERE body = 'Sneaky'").channel, "all", "a contractor can't post into the customer's line");
});
await check("contacts show by role with call buttons", async () => {
  await marco.post("/jobs/2/contacts", { role: "Plumber", name: "Lou Pipes", phone: "780-555-0155" });
  const r = await sam.get("/jobs/2");
  assert.match(r.text_, /Lou Pipes/); assert.match(r.text_, /tel:7805550155/); assert.match(r.text_, /Project manager/);
});

console.log("vetting and reports");
await check("the desk verifies checks and approves a trade, who can then bid", async () => {
  for (const id of [10, 11, 12]) await office.post(`/desk/docs/${id}`, { v: "verified" });
  await office.post("/desk/trades/12", { status: "approved" });
  assert.equal(q1("SELECT status FROM contractors WHERE user_id = 12").status, "approved");
  assert.match((await jess.get("/profile")).text_, /Door Men verified/);
});
await check("expired insurance shows as a warning, not a badge", async () => {
  DB.raw.prepare("UPDATE contractor_docs SET expires_on = '2020-01-01' WHERE id = 2").run();
  const r = await pat.get("/trades/10");
  assert.match(r.text_, /Liability insurance expired/); assert.match(r.text_, /Not fully verified yet/);
  DB.raw.prepare("UPDATE contractor_docs SET expires_on = '2027-08-31' WHERE id = 2").run();
});
await check("reports compare periods with arrows", async () => {
  assert.equal(change(110, 100), 10); assert.equal(change(50, 100), -50); assert.equal(change(5, 0), null);
  const r = await office.get("/desk/reports");
  assert.match(r.text_, /Door Men fees earned/); assert.match(r.text_, /Last 12 months/);
});
await check("every desk page and the seeded commercial job render", async () => {
  for (const p of ["/desk", "/desk/tickets", "/desk/trades", "/desk/reports", "/jobs/2", "/tickets/1", "/jobs/1", "/jobs/3"]) assert.equal((await office.get(p)).status, 200, p);
  for (const p of ["/my", "/work", "/profile", "/jobs/1"]) assert.equal((await dana.get(p)).status, 200, p);
});

console.log("Stripe (test mode, fake)");
await check("live keys are refused unless switched on", async () => {
  env = { ...baseEnv, PAYMENTS: "stripe", STRIPE_SECRET_KEY: "sk_live_x" };
  const r = await sam.post(`/stages/3/fund`, {});
  assert.equal(r.status, 400, "stage 3 waits for stage 2 anyway");
  DB.raw.prepare("UPDATE milestones SET status = 'released' WHERE id = 2").run();
  const r2 = await sam.post(`/stages/3/fund`, {});
  assert.equal(r2.status, 503);
  env = baseEnv;
});
await check("funding opens Checkout with bank debit first; the webhook marks it funded; release transfers the net", async () => {
  env = { ...baseEnv, PAYMENTS: "stripe", STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_t" };
  const r = await sam.post(`/stages/3/fund`, {});
  assert.match(r.headers.get("location"), /^https:\/\/checkout\.stripe\.com/);
  const c = calls.filter((x) => x.url.endsWith("/checkout/sessions")).pop().body;
  assert.equal(c["payment_method_types[0]"], "acss_debit"); assert.equal(c["payment_method_options[acss_debit][mandate_options][transaction_type]"], "business");
  assert.equal(c["line_items[0][price_data][unit_amount]"], "700000"); assert.equal(c["payment_intent_data[transfer_group]"], "DM-K8M3P");
  const ev = JSON.stringify({ id: "evt_1", type: "checkout.session.async_payment_succeeded", data: { object: { payment_intent: "pi_9", metadata: { doormen_stage: "3" } } } });
  const t = Math.floor(Date.now() / 1000);
  const sig = createHmac("sha256", "whsec_t").update(`${t}.${ev}`).digest("hex");
  const w = await handle(new Request("https://doormen.test/stripe/webhook", { method: "POST", headers: { "stripe-signature": `t=${t},v1=${sig}` }, body: ev }), env, {});
  assert.equal(w.status, 200);
  assert.equal(q1("SELECT status FROM milestones WHERE id = 3").status, "funded");
  const bad = await handle(new Request("https://doormen.test/stripe/webhook", { method: "POST", headers: { "stripe-signature": `t=${t},v1=deadbeef` }, body: ev }), env, {});
  assert.equal(bad.status, 400);
  await office.post("/stages/3/approve", {});
  const tr = calls.filter((x) => x.url.endsWith("/transfers")).pop().body;
  assert.equal(tr.amount, String(700000 - 23465)); assert.equal(tr.destination, "acct_simulated_11"); assert.equal(tr.source_transaction, "ch_test_9");
  assert.equal(q1("SELECT status FROM milestones WHERE id = 3").status, "released");
  env = baseEnv;
});

console.log("easier to use (2026-12-01)");
const notes = (uid, like) => q1("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND text LIKE ?", uid, like).n;
await check("sign-in lasts 30 days on a phone", async () => {
  const r = await browser().post("/signin", { email: "pat@example.test", password: "Demo-pass-2026" });
  assert.match(r.headers.get("set-cookie"), /Max-Age=2592000/);
});
let visitor, vJob;
await check("a visitor posts a job and makes their account in one form; trades in that trade hear about it", async () => {
  visitor = browser();
  assert.match((await visitor.get("/jobs/new")).text_, /Your account, so you can see the bids/);
  const bad = await visitor.post("/jobs", { title: "Fix back fence", trade: "Fencing and decks", description: "Two panels down.", area: "Ritchie, Edmonton", name: "Robin Visitor", email: "pat@example.test", password: "Long-enough-1", terms: "on" }, { multipart: true });
  assert.match(bad.text_, /already an account/); assert.match(bad.text_, /Fix back fence/, "what they typed is kept");
  const before = notes(10, "New fencing%");
  const r = await visitor.post("/jobs", { title: "Fix back fence", trade: "Fencing and decks", description: "Two panels down.", area: "Ritchie, Edmonton", address: "1 Hidden Rd", name: "Robin Visitor", email: "robin@example.test", password: "Long-enough-1", terms: "on", photos: [jpeg()] }, { multipart: true });
  assert.equal(r.status, 303); vJob = Number(r.headers.get("location").match(/\/jobs\/(\d+)/)[1]);
  assert.equal((await visitor.get("/my")).status, 200, "signed in straight away");
  assert.equal(notes(10, "New fencing%"), before + 1);
});
await check("a bid that doesn't go through keeps everything the contractor typed", async () => {
  const r = await dana.post(`/jobs/${vJob}/bid`, { scope: "Replace two panels, reuse posts", t0: "Panels", a0: "", t1: "", a1: "" });
  assert.equal(r.status, 200); assert.match(r.text_, /Stage 1 needs both a name and an amount/);
  assert.match(r.text_, /Replace two panels, reuse posts/); assert.match(r.text_, /value="Panels"/);
  assert.match(r.text_, /placeholder="e\.g\. Main work"/, "stage names start blank, with hints");
});
await check("bidders ask questions; the answer shows to every bidder without saying who asked", async () => {
  await dana.post(`/jobs/${vJob}/questions`, { body: "Are the posts wood or metal?" });
  const robin = q1("SELECT id FROM users WHERE email = 'robin@example.test'").id;
  assert.equal(notes(robin, "A contractor asked%"), 1);
  const qid = q1("SELECT id FROM job_questions WHERE job_id = ?", vJob).id;
  assert.equal((await marco.post(`/questions/${qid}/answer`, { answer: "Hack" })).status, 403);
  await visitor.post(`/questions/${qid}/answer`, { answer: "Wood, set in concrete." });
  const m = (await marco.get(`/jobs/${vJob}`)).text_;
  assert.match(m, /Are the posts wood or metal/); assert.match(m, /Wood, set in concrete/); assert.doesNotMatch(m, /Northside Tile|Dana/);
  assert.equal(notes(10, "The customer answered%"), 1);
});
await check("the customer changes the job, gives it more time, and bids close on the date", async () => {
  await dana.post(`/jobs/${vJob}/bid`, { scope: "Two panels", t0: "Panels", a0: "900" });
  assert.equal(notes(q1("SELECT id FROM users WHERE email = 'robin@example.test'").id, "New bid%"), 1);
  await visitor.post(`/jobs/${vJob}/edit`, { title: "Fix back fence and gate", trade: "Fencing and decks", description: "Two panels and the gate.", area: "Ritchie, Edmonton" });
  assert.equal(q1("SELECT title FROM jobs WHERE id = ?", vJob).title, "Fix back fence and gate");
  assert.equal(notes(10, "The customer changed%"), 1);
  DB.raw.prepare("UPDATE jobs SET bids_close_at = datetime('now','-1 hour') WHERE id = ?").run(vJob);
  assert.equal((await marco.post(`/jobs/${vJob}/bid`, { scope: "x", t0: "A", a0: "5" })).status, 400);
  assert.doesNotMatch((await marco.get("/work?trade=Fencing+and+decks")).text_, /Fix back fence/);
  assert.match((await visitor.get(`/jobs/${vJob}`)).text_, /Bidding has closed/);
  await visitor.post(`/jobs/${vJob}/extend`, {});
  assert.ok(q1("SELECT bids_close_at > datetime('now','+6 days') ok FROM jobs WHERE id = ?", vJob).ok);
  await visitor.post(`/jobs/${vJob}/cancel`, {});
  assert.equal(q1("SELECT status FROM jobs WHERE id = ?", vJob).status, "cancelled");
  assert.equal(notes(10, "%was cancelled%"), 1);
});
await check("Updates: the count shows in the menu and clears once read", async () => {
  const r = await dana.get("/my");
  assert.match(r.text_, /class="count">\d+</);
  assert.match((await dana.get("/updates")).text_, /You won|New fencing/);
  assert.equal(q1("SELECT COUNT(*) n FROM notifications WHERE user_id = 10 AND read_at IS NULL").n, 0);
});
await check("emails go out through Resend only when it's switched on", async () => {
  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => { if (String(url) === "https://api.resend.com/emails") { sent.push(JSON.parse(init.body)); return Response.json({ id: "em_1" }); } return realFetch(url, init); };
  await sam.post("/jobs/2/messages", { ch: "all", body: "No email yet" });
  env = { ...baseEnv, RESEND_API_KEY: "re_test", MAIL_FROM: "The Door Men <hello@doormen.test>" };
  await sam.post("/jobs/2/messages", { ch: "all", body: "Is the crew here Monday?" });
  env = baseEnv; globalThis.fetch = realFetch;
  assert.equal(sent.length, 1, "to the contractor only");
  assert.match(sent[0].text, /Is the crew here Monday/); assert.match(sent[0].text, /https:\/\/doormen\.test\/jobs\/2/); assert.equal(sent[0].to, "marco@example.test");
});
await check("forgot password: a one-hour link, used once; the desk can make one too", async () => {
  await browser().post("/forgot", { email: "lee@example.test" });
  const lee = q1("SELECT id FROM users WHERE email = 'lee@example.test'").id;
  const link = q1("SELECT link FROM notifications WHERE user_id = ? ORDER BY id DESC", lee).link;
  assert.match(link, /^\/reset\/[a-f0-9]{64}$/);
  const b = browser();
  assert.equal((await b.get(link)).status, 200);
  assert.match((await b.post(link, { password: "short" })).text_, /10 characters|at least/);
  const r = await b.post(link, { password: "Brand-new-pass-9" });
  assert.equal(r.status, 303);
  assert.equal((await browser().post("/signin", { email: "lee@example.test", password: "Brand-new-pass-9" })).status, 303);
  assert.equal((await browser().get(link)).status, 400, "used once");
  assert.equal((await browser().post("/forgot", { email: "nobody@example.test" })).status, 200, "same answer either way");
  const d = await office.post("/desk/reset", { email: "lee@example.test" });
  assert.match(d.text_, /https:\/\/doormen\.test\/reset\/[a-f0-9]{64}/);
  assert.equal((await dana.post("/desk/reset", { email: "lee@example.test" })).status, 403);
});
await check("a finished stage: reminders on day 3 and 6, approved and paid on day 7 unless there's a ticket", async () => {
  const { scheduled } = await imp("worker.js");
  DB.raw.prepare("INSERT INTO milestones (job_id, seq, title, amount_cents, fee_cents, status, funded_at, submitted_at) VALUES (2, 20, 'Auto test', 10000, 500, 'submitted', datetime('now','-5 days'), datetime('now','-4 days'))").run();
  const mid = q1("SELECT id FROM milestones WHERE job_id = 2 AND seq = 20").id;
  await scheduled({}, env, {}); await scheduled({}, env, {});
  assert.equal(notes(3, "Reminder: stage 20%"), 1, "day-3 reminder once");
  assert.equal(q1("SELECT status FROM milestones WHERE id = ?", mid).status, "submitted");
  DB.raw.prepare("UPDATE milestones SET submitted_at = datetime('now','-8 days') WHERE id = ?").run(mid);
  await scheduled({}, env, {});
  assert.equal(q1("SELECT status FROM milestones WHERE id = ?", mid).status, "released");
  assert.match(q1("SELECT body FROM messages WHERE job_id = 2 ORDER BY id DESC LIMIT 1 OFFSET 1").body, /approved automatically/);
  DB.raw.prepare("INSERT INTO milestones (job_id, seq, title, amount_cents, fee_cents, status, funded_at, submitted_at) VALUES (2, 21, 'Ticket test', 10000, 500, 'disputed', datetime('now','-9 days'), datetime('now','-8 days'))").run();
  await scheduled({}, env, {});
  assert.equal(q1("SELECT status FROM milestones WHERE job_id = 2 AND seq = 21").status, "disputed", "a ticket stops the clock");
});
await check("approved while payouts aren't connected: the contractor is told, and paid when they connect", async () => {
  DB.raw.prepare("UPDATE contractors SET payouts_ready = 0 WHERE user_id = 11").run();
  DB.raw.prepare("INSERT INTO milestones (job_id, seq, title, amount_cents, fee_cents, status, funded_at, submitted_at) VALUES (2, 22, 'Payout test', 10000, 500, 'submitted', datetime('now'), datetime('now'))").run();
  const mid = q1("SELECT id FROM milestones WHERE job_id = 2 AND seq = 22").id;
  await sam.post(`/stages/${mid}/approve`, {});
  assert.equal(q1("SELECT status FROM milestones WHERE id = ?", mid).status, "approved");
  assert.equal(notes(11, "Stage 22 is approved. Connect payouts%"), 1);
  assert.match((await marco.get("/jobs/2")).text_, /paid out as soon as you/);
  await marco.post("/profile/payouts", {});
  assert.equal(q1("SELECT status FROM milestones WHERE id = ?", mid).status, "released");
});
await check("the contractor can ask the customer to fund the next stage (once a day)", async () => {
  DB.raw.prepare("INSERT INTO milestones (job_id, seq, title, amount_cents, fee_cents, status) VALUES (2, 23, 'Next stage', 10000, 500, 'pending')").run();
  DB.raw.prepare("UPDATE milestones SET status = 'released' WHERE job_id = 2 AND status NOT IN ('pending','released','refunded') AND seq != 23").run();
  DB.raw.prepare("UPDATE jobs SET status = 'active' WHERE id = 2").run();
  const mid = q1("SELECT id FROM milestones WHERE job_id = 2 AND seq = 23").id;
  assert.match((await marco.get("/jobs/2")).text_, /Ask the customer to fund it/);
  await marco.post(`/stages/${mid}/nudge`, {}); await marco.post(`/stages/${mid}/nudge`, {});
  assert.equal(notes(3, "The contractor is ready for stage 23%"), 1);
  assert.match((await sam.get("/jobs/2")).text_, /Next step:<\/b> fund stage 23/);
});
await check("a ticket with a mistake comes back with what was typed", async () => {
  const r = await sam.post("/jobs/2/tickets", { kind: "delay", summary: "", ask: "Two more days please", change: "abc" }, { multipart: true });
  assert.equal(r.status, 200); assert.match(r.text_, /Tell us what happened/); assert.match(r.text_, /Two more days please/);
  assert.match(r.text_, /value="delay" selected/);
});
await check("email choices: chat emails stop on 'only what needs me', password links always go", async () => {
  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => { if (String(url) === "https://api.resend.com/emails") { sent.push(JSON.parse(init.body)); return Response.json({ id: "em" }); } return realFetch(url, init); };
  env = { ...baseEnv, RESEND_API_KEY: "re_test", MAIL_FROM: "The Door Men <hello@doormen.test>" };
  await marco.post("/updates/email", { level: "important" });
  assert.match((await marco.get("/updates")).text_, /value="important" data-autosubmit checked/);
  await sam.post("/jobs/2/messages", { ch: "all", body: "Chat that shouldn't email" });
  assert.equal(sent.length, 0);
  await marco.post("/updates/email", { level: "none" });
  await browser().post("/forgot", { email: "marco@example.test" });
  assert.equal(sent.length, 1); assert.match(sent[0].text, /reset/);
  env = baseEnv; globalThis.fetch = realFetch;
  await marco.post("/updates/email", { level: "all" });
});
await check("every job opens with the person's next step, dates in plain words, and a bid table", async () => {
  assert.match((await sam.get("/jobs/2")).text_, /Your next step/);
  const p = (await pat.get("/jobs/1")).text_;
  assert.match(p, /Your next step/);
  assert.match(p, /<table class="cmp">/); assert.match(p, /Bids close<\/dt><dd>[A-Z][a-z]{2}, [A-Z][a-z]{2} \d+/);
  assert.match((await dana.get("/jobs/1")).text_, /Your next step/);
  assert.match((await sam.get("/jobs/2")).text_, /In plain words/);
});
await check("phones can add it to the home screen", async () => {
  const r = (await dana.get("/my")).text_;
  assert.match(r, /data-install hidden/); assert.match(r, /apple-touch-icon/);
});
await check("new contractors show years in business and New here", async () => {
  DB.raw.prepare("UPDATE contractors SET years = 12 WHERE user_id = 12").run();
  const r = await pat.get("/trades/12");
  assert.match(r.text_, /12 years in business/); assert.match(r.text_, /New here/);
});


// ---------- invited bids: private links, no account ----------
{
  const desk = await as("office@doormen.test");
  const J = async (r) => { const v = JSON.parse(r.text_); v.status_ = r.status; return v; };
  const send = async (b, p, d, ip) => J(await b.json(p, d, ip));
  const act = async (name, d = {}) => { const r = await send(desk, "/desk/bids/do", { act: name, ...d }); return r; };
  const must = async (name, d) => { const r = await act(name, d); assert.equal(r.status_, 200, name + ": " + r.error); return r; };
  const inDays = (n) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Edmonton" }).format(new Date(Date.now() + n * 864e5));
  const line = [[10, 60, 60, 20, 120, 70, 200, 30]];
  const bid = (o = {}) => ({ price: 1050, start: inDays(3), finish: inDays(5), signer: "Dee Test", sig: line, rev: 1, ...o });
  const phone = browser();   // a trade: never signed in
  const path_ = (link) => new URL(link).pathname;
  let job, a, b, la, lb, photo;

  await check("invited bids: the desk makes a job with a photo, a private note and two trades", async () => {
    photo = (await J(await desk.jpeg("/desk/bids/photo"))).id;
    a = (await must("saveTrade", { name: "Dee Test", contact: "780 555 0100" })).id;
    b = (await must("saveTrade", { name: "Moe Test", contact: "moe@example.test" })).id;
    const r = await must("saveJob", { address: "12 Test Street, Edmonton", place: "Side door", buy: "us", items: [{ t: "Fix the baseboard", d: "By the tub", photo }, { t: "New caulk" }], mats: [{ q: 2, n: "Baseboard", p: 14.5 }], who: [a, b] });
    job = r.id; await must("note", { id: job, text: "PRIVATE budget 200, pays 45 an hour, door 4321" });
    const S = (await act("mark", { id: Object.keys(r.state.bids)[0], what: "sent" })).state;
    assert.equal(Object.keys(S.bids).length, 2); assert.equal(S.notes[job].t.slice(0, 7), "PRIVATE");
    const id = (t) => Object.keys(S.bids).find((k) => S.bids[k].trade === t); a = { trade: a, bid: id(a) }; b = { trade: b, bid: id(b) };
  });
  await check("invited bids: each trade gets a link nobody can guess, and only its hash is kept", async () => {
    la = path_((await must("link", { id: a.bid })).link); lb = path_((await must("link", { id: b.bid })).link);
    assert.match(la, /^\/b\/[a-z0-9]{24}$/); assert.notEqual(la, lb);
    assert.ok(!JSON.stringify(DB.raw.prepare("SELECT * FROM invite_links").all()).includes(la.slice(3)));
    assert.equal((await phone.get(la.slice(0, -1) + (la.endsWith("a") ? "b" : "a") + "/view")).status, 404);
    const again = path_((await must("link", { id: a.bid })).link);
    assert.notEqual(again, la); assert.equal((await phone.get(la + "/view")).status, 200, "the first link still works"); assert.equal((await phone.get(again + "/view")).status, 200);
  });
  await check("invited bids: opening the link needs no account, and is kept out of search and caches", async () => {
    const r = await phone.get(la);
    assert.equal(r.status, 200); assert.match(r.headers.get("x-robots-tag"), /noindex/); assert.equal(r.headers.get("referrer-policy"), "no-referrer"); assert.equal(r.headers.get("cache-control"), "no-store");
    assert.ok(!r.text_.includes("12 Test Street"), "a link preview in a text shows no address");
    assert.equal(q1("SELECT opened_at FROM invite_bids WHERE id = ?", Number(a.bid)).opened_at, null, "a phone's link preview isn't an open");
    await send(desk, la + "/opened", {}); assert.equal(q1("SELECT opened_at FROM invite_bids WHERE id = ?", Number(a.bid)).opened_at, null, "the desk looking isn't either");
    await send(phone, la + "/opened", {}); assert.ok(q1("SELECT opened_at FROM invite_bids WHERE id = ?", Number(a.bid)).opened_at);
  });
  await check("invited bids: a trade never sees the private note, the other trade, or anyone's phone number", async () => {
    await send(phone, lb + "/sign", bid({ price: 777.77, signer: "Moe Test" }));
    const t = (await phone.get(la + "/view")).text_;
    for (const x of ["PRIVATE", "4321", "45 an hour", "Moe", "777", "555 0100", "example.test"]) assert.ok(!t.includes(x), "leaked: " + x);
    const v = JSON.parse(t); assert.deepEqual(Object.keys(v).sort(), ["bid", "job", "me"]); assert.deepEqual(Object.keys(v.job).sort(), ["address", "buy", "items", "mats", "place", "rev"]); assert.deepEqual(Object.keys(v.bid), ["name"]);
  });
  await check("invited bids: photos open only through a link to that job", async () => {
    const r = await phone.get(`${la}/photo/${photo}`); assert.equal(r.status, 200); assert.equal(r.headers.get("content-type"), "image/jpeg");
    const other = q1("SELECT id FROM files WHERE kind != 'invite' LIMIT 1") || { id: 99999 };
    DB.raw.prepare("INSERT INTO files (user_id, kind, mime, bytes, data) VALUES (1,'invite','image/jpeg',1,'AA==')").run();
    const stray = q1("SELECT MAX(id) id FROM files").id;
    assert.equal((await phone.get(`${la}/photo/${stray}`)).status, 404); assert.equal((await phone.get(`${la}/photo/${other.id}`)).status, 404);
    assert.equal((await phone.get("/files/" + photo)).status, 303, "the desk's own address wants a sign-in");
    assert.equal((await marco.get("/files/" + photo)).status, 404, "other accounts can't open it either");
  });
  await check("invited bids: the desk side is for admins only", async () => {
    assert.equal((await phone.get("/desk/bids")).status, 303);
    for (const who of [phone, marco, sam]) {
      assert.equal((await who.get("/desk/bids/state")).status, 401);
      assert.equal((await who.json("/desk/bids/do", { act: "approve", id: a.bid })).status, 401);
      assert.equal((await who.jpeg("/desk/bids/photo")).status, 401);
    }
    assert.equal((await marco.get("/desk/bids")).status, 403);
    for (const x of ["constructor", "__proto__", "toString"]) assert.equal((await act(x)).status_, 404);
    assert.equal((await desk.post("/desk/bids/do", { act: "clear", id: a.bid })).status, 415, "a plain form from elsewhere does nothing");
  });
  await check("invited bids: empty, backwards, past or unsigned bids are sent back", async () => {
    for (const [o, re] of [[{ price: 0 }, /price/], [{ price: "abc" }, /price/], [{ start: "2027-02-30" }, /both days/], [{ finish: inDays(1) }, /before your start/], [{ start: inDays(-3) }, /passed/], [{ signer: "  " }, /name/], [{ sig: [[1, 1, 2, 2]] }, /Sign in the box/], [{ sig: [["<script>", 2]] }, /Sign in the box/], [{ sig: null }, /Sign in the box/], [{ rev: 9 }, /changed/]]) {
      const r = await send(phone, la + "/sign", bid(o), "9.9.9." + Math.floor(Math.random() * 250)); assert.ok(r.status_ >= 400 && r.status_ < 500, JSON.stringify(o)); assert.match(r.error, re);
    }
    assert.equal(q1("SELECT signature_id FROM invite_bids WHERE id = ?", Number(a.bid)).signature_id, null);
  });
  await check("invited bids: a signed bid keeps the job as it was signed, even if the job changes", async () => {
    const before = q1("SELECT COUNT(*) n FROM notifications WHERE text LIKE 'Dee Test sent a signed bid%'").n;
    const r = await send(phone, la + "/sign", { ...bid(), snap: { address: "FORGED" }, job: 1, ok: true });
    assert.equal(r.status_, 200, r.error); assert.equal(r.bid.price, 1050); assert.equal(r.bid.snap.address, "12 Test Street, Edmonton"); assert.ok(!r.bid.ok);
    assert.ok(q1("SELECT COUNT(*) n FROM notifications WHERE text LIKE 'Dee Test sent a signed bid%'").n > before, "the desk hears about it");
    const S = (await must("saveJob", { id: job, address: "12 Test Street, Edmonton", place: "Side door", buy: "them", items: [{ t: "Something else" }], mats: [] })).state;
    assert.equal(S.jobs[job].rev, 2); assert.equal(S.bids[a.bid].rev, 1); assert.equal(S.bids[a.bid].snap.items.length, 2);
    assert.equal((await phone.get(`${la}/photo/${photo}`)).status, 200, "the signed copy still has its photo");
  });
  await check("invited bids: ask for a better price, and the new signature is added, never written over", async () => {
    await must("ask", { id: a.bid, text: "Can you start sooner?" });
    assert.equal(JSON.parse((await phone.get(la + "/view")).text_).bid.ask.t, "Can you start sooner?");
    assert.ok(!(await phone.get(lb + "/view")).text_.includes("sooner"));
    assert.equal((await send(phone, la + "/sign", bid({ price: 990.5, start: inDays(1), rev: 2 }))).bid.price, 990.5);
    assert.deepEqual(DB.raw.prepare("SELECT price_cents FROM invite_signatures WHERE bid_id = ? ORDER BY id").all(Number(a.bid)).map((x) => x.price_cents), [105000, 99050]);
  });
  await check("invited bids: one yes per job, only for the bid that was looked at, and signed by both sides", async () => {
    const st = JSON.parse((await desk.get("/desk/bids/state")).text_), yes = (x) => act("approve", { id: x.bid, name: "Joseph Test", sig: line, signedAt: st.bids[x.bid].signedAt });
    assert.match((await act("approve", { id: a.bid, name: "Joseph Test", sig: line, signedAt: 1 })).error, /changed/);
    assert.match((await act("approve", { id: a.bid, name: "Joseph Test", sig: [], signedAt: st.bids[a.bid].signedAt })).error, /Sign/);
    assert.equal((await yes(a)).status_, 200); assert.equal((await yes(a)).status_, 409);
    assert.match((await yes(b)).error, /Another trade already has this job/);
    assert.equal(JSON.parse((await phone.get(la + "/view")).text_).bid.ok.name, "Joseph Test"); assert.ok(!JSON.parse((await phone.get(lb + "/view")).text_).bid.ok);
    assert.equal((await send(phone, la + "/sign", bid({ rev: 2, price: 5000 }))).status_, 409, "an approved bid can't be changed");
    assert.equal((await act("pass", { id: a.bid, on: true })).status_, 409);
    await must("unapprove", { id: a.bid }); assert.equal((await yes(b)).status_, 200); await must("unapprove", { id: b.bid });
    await must("pass", { id: b.bid, on: true }); assert.equal((await send(phone, lb + "/sign", bid({ rev: 2 }))).status_, 409);
  });
  await check("invited bids: the page asks before a door code goes out; paint codes, sizes and voltages are fine", async () => {
    const re = eval(readFileSync(path.join(root, "public/bids/app.js"), "utf8").match(/const DOORCODE = (.+);\n/)[1]);
    for (const t of ["Side door, code 4321", "lockbox is 9911", "gate code: 0044", "Code 4321 for the side door", "access code 4321", "Side door 4321"]) assert.ok(re.test(t), t);
    for (const t of ["Paint the door, paint code 2121", "New lock, 2 keys", "Smoke alarm 120V hardwired", "Replace keypad, Schlage BE365", "4445 Kinsella Green SW", "Door 2032 x 813 mm"]) assert.ok(!re.test(t), t);
  });
  await check("invited bids: moving the job changes what a trade signs, so they look again", async () => {
    const r = await must("saveJob", { id: job, address: "14 Test Street, Edmonton", place: "Side door", buy: "them", items: [{ t: "Something else" }], mats: [] });
    assert.equal(r.state.jobs[job].rev, 3); assert.equal((await send(phone, la + "/sign", bid({ rev: 2 }), "8.8.8.8")).status_, 409);
  });
  await check("invited bids: the desk can't sign for a trade, and an approved bid can't be wiped or removed", async () => {
    assert.equal((await send(desk, la + "/sign", bid({ rev: 3 }))).status_, 403);
    const at = JSON.parse((await desk.get("/desk/bids/state")).text_).bids[a.bid].signedAt; await must("approve", { id: a.bid, name: "Joseph Test", sig: line, signedAt: at });
    for (const x of ["clear", "remove"]) assert.equal((await act(x, { id: a.bid })).status_, 409, x);
    const n = q1("SELECT COUNT(*) n FROM invite_signatures").n; await must("unapprove", { id: a.bid }); assert.equal(q1("SELECT COUNT(*) n FROM invite_signatures").n, n);
  });
  await check("invited bids: a job with a missing trade or photo isn't half saved", async () => {
    const n = () => q1("SELECT COUNT(*) n FROM invite_jobs").n, was = n(), j = { address: "9 B Street", items: [{ t: "x" }], mats: [] };
    assert.equal((await act("saveJob", { ...j, who: [99999] })).status_, 404); assert.equal((await act("saveJob", { ...j, items: [{ t: "x", photo: 99999 }] })).status_, 400); assert.equal(n(), was);
  });
  await check("invited bids: taking a trade off, or deleting the job, stops the link; the signatures stay on record", async () => {
    await must("remove", { id: a.bid }); assert.equal((await phone.get(la + "/view")).status, 404); assert.equal((await phone.get(`${la}/photo/${photo}`)).status, 404);
    await must("invite", { job, trade: a.trade }); assert.equal((await phone.get(la + "/view")).status, 404, "an old link doesn't come back");
    await must("invite", { job, trade: a.trade }); assert.equal(q1("SELECT COUNT(*) n FROM invite_bids WHERE job_id = ? AND trade_id = ? AND removed_at IS NULL", Number(job), Number(a.trade)).n, 1, "asked once, not twice");
    await must("deleteJob", { id: job }); assert.equal((await phone.get(lb + "/view")).status, 404); assert.ok(q1("SELECT COUNT(*) n FROM invite_signatures").n >= 3);
  });
  await check("invited bids: nothing of it shows on the public job board", async () => { assert.ok(!(await marco.get("/work")).text_.includes("12 Test Street")); });
}

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) { console.log("Failed:\n - " + failures.join("\n - ")); process.exit(1); }
