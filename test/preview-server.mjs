// Click-through preview on your computer without Cloudflare: node test/preview-server.mjs  ->  http://localhost:8788
// In-memory database with the demo data (password Demo-pass-2026 for every account), test payments, no network.
import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const { handle } = await import(pathToFileURL(path.join(root, "src", "worker.js")).href);
const db = new DatabaseSync(":memory:");
for (const f of [...readdirSync(path.join(root, "migrations")).sort().map((f) => path.join(root, "migrations", f)), path.join(root, "seed", "demo.sql")]) db.exec(readFileSync(f, "utf8"));
const fix = (v) => (v === undefined ? null : v);
const stmt = (sql, params = []) => ({
  bind: (...p) => stmt(sql, p.map(fix)),
  runSync: () => ({ meta: { changes: Number(db.prepare(sql).run(...params).changes) } }),
  first: async () => db.prepare(sql).get(...params) ?? null,
  all: async () => ({ results: db.prepare(sql).all(...params) }),
  run: async () => { const r = db.prepare(sql).run(...params); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; },
});
const DB = { prepare: (sql) => stmt(sql), batch: async (l) => { db.exec("BEGIN"); try { const o = l.map((s) => s.runSync()); db.exec("COMMIT"); return o; } catch (e) { db.exec("ROLLBACK"); throw e; } } };
const TYPES = { ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json", ".png": "image/png", ".jpg": "image/jpeg", ".ttf": "font/ttf" };
const ASSETS = { fetch: async (req) => { const p = path.join(root, "public", new URL(req.url).pathname); return existsSync(p) ? new Response(readFileSync(p), { headers: { "content-type": TYPES[path.extname(p)] || "application/octet-stream" } }) : new Response("not found", { status: 404 }); } };
const env = { DB, ASSETS, PAYMENTS: "simulated", ALLOW_SIMULATED_PAYMENTS: "yes" };
const port = Number(process.env.PORT || 8788);

createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  const body = ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks);
  const r = await handle(new Request(`http://localhost:${port}${req.url}`, { method: req.method, headers: req.headers, body, duplex: "half" }), env, {});
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(Buffer.from(await r.arrayBuffer()));
}).listen(port, () => console.log(`The Door Men preview: http://localhost:${port}  (sign in as pat@example.test, sam@example.test, marco@example.test, dana@example.test or office@doormen.test; password Demo-pass-2026)`));
