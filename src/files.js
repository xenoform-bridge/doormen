// Photos and documents. Phones shrink photos before upload (public/app.js), so each fits in D1 (about 1.5 MB).
import { fail, audit } from "./lib.js";
import { jobById, roleOn } from "./access.js";

export const MAX_BYTES = 1_500_000;
const OK = /^(image\/(jpeg|png|webp|heic|heif)|application\/pdf)$/;

function b64(buf) {
  let s = ""; const a = new Uint8Array(buf);
  for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Save every file in a multipart form field ("photos" by default). Returns the new ids. */
export async function saveUploads(env, req, fd, { user, jobId = null, milestoneId = null, ticketId = null, kind = "photo", field = "photos", max = 12 }) {
  const files = fd.getAll(field).filter((f) => f && typeof f !== "string" && f.size > 0);
  if (files.length > max) fail(400, `Up to ${max} files at a time.`);
  const ids = [];
  for (const f of files) {
    const mime = (f.type || "").toLowerCase();
    if (!OK.test(mime)) fail(400, "Photos (JPG, PNG, HEIC) or PDF only.");
    if (f.size > MAX_BYTES) fail(400, "That file is too big. Photos taken in the app are shrunk automatically; for a PDF, keep it under 1.5 MB.");
    const caption = String(fd.get("caption") || "").slice(0, 200) || null;
    const r = await env.DB.prepare("INSERT INTO files (job_id, user_id, milestone_id, ticket_id, kind, caption, mime, bytes, data) VALUES (?,?,?,?,?,?,?,?,?)")
      .bind(jobId, user.id, milestoneId, ticketId, kind, caption, mime, f.size, b64(await f.arrayBuffer())).run();
    ids.push(r.meta.last_row_id);
  }
  if (ids.length && jobId) await audit(env, user, jobId, "upload", `${ids.length} ${kind}`, req);
  return ids;
}

export async function listFiles(env, jobId, where = "", ...binds) {
  const r = await env.DB.prepare(`SELECT id, kind, caption, mime, user_id, milestone_id, ticket_id, created_at FROM files WHERE job_id = ? ${where} ORDER BY id`).bind(jobId, ...binds).all();
  return r.results;
}

export async function serveFile(env, user, id) {
  const f = await env.DB.prepare("SELECT * FROM files WHERE id = ?").bind(Number(id) || 0).first();
  if (!f) fail(404, "Not found.");
  let ok = false;
  if (user && user.role === "admin") ok = true;
  else if (f.job_id) {
    const job = await jobById(env, f.job_id);
    const r = await roleOn(env, user, job);
    ok = r === "customer" || r === "contractor" || (r === "bidder" && f.kind === "photo");
  } else ok = !!user && f.user_id === user.id;   // a contractor's own documents
  if (!ok) fail(404, "Not found.");
  const bin = Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0));
  return new Response(bin, { headers: { "content-type": f.mime, "cache-control": "private, max-age=3600", "x-content-type-options": "nosniff", "content-disposition": f.mime === "application/pdf" ? "inline" : "inline" } });
}
