// Shared helpers: errors, responses, form bodies, hashing, sessions, audit trail, money and dates.

// Phones: stay signed in for 30 days, or until 14 days without a visit (Roxanne, 2026-12-01: sign-in kept dropping)
export const SESSION_IDLE_MIN = 14 * 24 * 60;
export const SESSION_MAX_HOURS = 30 * 24;

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const fail = (status, message) => { throw new HttpError(status, message); };

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}
export const redirect = (to, headers = {}) => new Response(null, { status: 303, headers: { location: to, ...headers } });

// Form posts (application/x-www-form-urlencoded or multipart) as a plain object
export async function form(req, { multi = false } = {}) {
  const ct = req.headers.get("content-type") || "";
  if (!/form-urlencoded|multipart\/form-data/.test(ct)) fail(415, "Send a form.");
  const fd = await req.formData();
  const out = {};
  for (const [k, v] of fd.entries()) {
    if (typeof v !== "string") continue;
    out[k] = multi && k in out ? [].concat(out[k], v) : v;   // multi: repeated names (checkboxes) become arrays
  }
  return out;
}

export const clean = (v, max = 300) => v == null ? null : String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, max) || null;
export const nowIso = () => new Date().toISOString();
export const toMs = (s) => s ? Date.parse(/[TZ]/.test(s) ? s : s.replace(" ", "T") + "Z") : NaN;
export const ip = (req) => req.headers.get("cf-connecting-ip") || "local";

export function slugify(s) {
  return String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "item";
}
export function checkEmail(e) {
  const v = clean(e, 200);
  if (!v || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) fail(400, "Enter a valid email address.");
  return v.toLowerCase();
}
export function int(v, { min = 0, max = 1e9, name = "number" } = {}) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) fail(400, `Enter a whole ${name} from ${min} to ${max}.`);
  return n;
}
// "12.50" or "12" -> 1250 cents
export function dollarsToCents(v) {
  const s = String(v ?? "").trim().replace(/^\$/, "");
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(s)) fail(400, "Enter a price like 12 or 12.50.");
  const [d, c = ""] = s.split(".");
  return Number(d) * 100 + Number((c + "00").slice(0, 2));
}
export const money = (cents) => (cents < 0 ? "-$" : "$") + (Math.abs(cents) / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

// Alberta local time for display, e.g. "Sat, Jun 13, 2026, 7:00 p.m."
export function localTime(iso, tz = "America/Edmonton") {
  if (!iso) return "";
  const d = new Date(toMs(iso));
  if (isNaN(d)) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }).format(d);
}
// <input type="datetime-local"> value (Alberta time) <-> UTC ISO
export function localInputToIso(v, tz = "America/Edmonton") {
  const s = clean(v, 20);
  if (!s) return null;
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (!m) fail(400, "Enter a date and time.");
  const asUtc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  // find the zone offset at that moment (twice, to settle across a DST change)
  let t = asUtc;
  for (let i = 0; i < 2; i++) t = asUtc - zoneOffsetMs(t, tz);
  return new Date(t).toISOString();
}
export function isoToLocalInput(iso, tz = "America/Edmonton") {
  if (!iso) return "";
  const t = toMs(iso);
  const d = new Date(t + zoneOffsetMs(t, tz));
  return d.toISOString().slice(0, 16);
}
function zoneOffsetMs(t, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
    .formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(t / 1000) * 1000;
}

// ---------- hashing and tokens ----------
const enc = new TextEncoder();
export const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
export const sha256 = async (s) => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
export const randomToken = (n = 32) => hex(crypto.getRandomValues(new Uint8Array(n)));
// Short reference codes people can read out over the phone: 10 characters, no 0/O/1/I
const CODE_CHARS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
export function ticketCode() {
  const b = crypto.getRandomValues(new Uint8Array(10));
  return [...b].map((x) => CODE_CHARS[x % 32]).join("").replace(/^(.{5})/, "$1-");
}

// PBKDF2-SHA256, 100k iterations (the Workers runtime maximum)
export async function hashPassword(password, saltHex) {
  const salt = saltHex || randomToken(16);
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode(salt), iterations: 100000 }, key, 256);
  return { hash: hex(bits), salt };
}
export function sameHash(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
export function checkPasswordStrength(pw) {
  if (typeof pw !== "string" || pw.length < 10) fail(400, "Use a password of at least 10 characters.");
  if (pw.length > 200) fail(400, "That password is too long.");
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) fail(400, "Use at least one letter and one number in your password.");
}

// ---------- sessions (30-day cookie) ----------
const COOKIE = "dm_s";
export function sessionCookie(token, req) {
  const secure = new URL(req.url).protocol === "https:" ? "; Secure" : "";
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MAX_HOURS * 3600}${secure}`;
}
export const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
function readCookie(req) {
  const m = (req.headers.get("cookie") || "").match(/(?:^|;\s*)dm_s=([a-f0-9]{64})/);
  return m ? m[1] : null;
}
export async function createSession(env, user) {
  const token = randomToken(32);
  await env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?,?,datetime('now', ?))")
    .bind(await sha256(token), user.id, `+${SESSION_MAX_HOURS} hours`).run();
  return token;
}
export async function currentUser(env, req) {
  const token = readCookie(req);
  if (!token) return null;
  const th = await sha256(token);
  const row = await env.DB.prepare("SELECT s.token_hash, s.last_seen_at, s.expires_at, u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?").bind(th).first();
  if (!row) return null;
  if (toMs(row.expires_at) < Date.now() || Date.now() - toMs(row.last_seen_at) > SESSION_IDLE_MIN * 60e3 || row.status !== "active") {
    await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(th).run();
    return null;
  }
  await env.DB.prepare("UPDATE sessions SET last_seen_at = datetime('now') WHERE token_hash = ?").bind(th).run();
  row.sessionHash = th;
  return row;
}

export async function audit(env, user, jobId, action, detail, req) {
  await env.DB.prepare("INSERT INTO audit_log (user_id, job_id, action, detail, ip) VALUES (?,?,?,?,?)")
    .bind(user ? user.id : null, jobId ?? null, action, detail ? String(detail).slice(0, 500) : null, req ? ip(req) : null).run();
}
export async function rateLimit(env, req, action, max, minutes) {
  const r = await env.DB.prepare("SELECT COUNT(*) n FROM audit_log WHERE ip = ? AND action = ? AND created_at > datetime('now', ?)")
    .bind(ip(req), action, `-${minutes} minutes`).first();
  if (r.n >= max) fail(429, "Too many tries. Please wait a few minutes and try again.");
}
// Wrong passwords per account, on top of the limit per address: LOCK_TRIES in LOCK_MINUTES pauses that email's sign-in.
// Counted in audit_log under a hash, so no email is logged. Same as Mytix.
export const LOCK_TRIES = 10, LOCK_MINUTES = 15;
const accountKey = async (email) => (await sha256("acct:" + email)).slice(0, 32);
export async function accountLocked(env, email) {
  if (!email) return false;
  const r = await env.DB.prepare("SELECT COUNT(*) n FROM audit_log WHERE action = 'signin_account_fail' AND detail = ? AND created_at > datetime('now', ?)")
    .bind(await accountKey(email), `-${LOCK_MINUTES} minutes`).first();
  return r.n >= LOCK_TRIES;
}
export async function recordAccountFail(env, email, req) {
  if (email) await audit(env, null, null, "signin_account_fail", await accountKey(email), req);
}
export function siteUrl(env, req) { return env.SITE_URL || new URL(req.url).origin; }

// ---------- dates people read (Edmonton time, words not numbers) ----------
const TZ = "America/Edmonton";
const thisYear = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric" }).format(new Date());
/** "Sun, Dec 6" for a date ("2026-12-06") or a stored UTC time; the year is added when it isn't this year. */
export function day(v) {
  if (!v) return "";
  const plain = /^\d{4}-\d{2}-\d{2}$/.test(v);
  const d = new Date(plain ? v + "T12:00:00Z" : toMs(v));
  if (isNaN(d)) return String(v);
  const tz = plain ? "UTC" : TZ;
  const y = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric" }).format(d);
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric", ...(y !== thisYear() ? { year: "numeric" } : {}) }).format(d);
}
/** "Sun, Dec 6, 9:04 PM" in Edmonton time, for a stored UTC time. */
export function when(v) {
  if (!v) return "";
  const d = new Date(toMs(v));
  if (isNaN(d)) return String(v);
  return `${day(v)}, ${new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }).format(d)}`;
}
