// Stripe Connect over plain fetch (no SDK), copied from Mytix. The Door Men uses SEPARATE CHARGES AND TRANSFERS:
// the customer pays a milestone to The Door Men, which holds it, then transfers the contractor's part on approval.
import { fail, hex } from "./lib.js";

const API = "https://api.stripe.com/v1/";

export function stripeOn(env) { return env.PAYMENTS === "stripe"; }
// The test pay page (no card) marks milestones funded for free, so it only works when switched on on purpose
// (ALLOW_SIMULATED_PAYMENTS = "yes", for local testing). A deploy that forgets PAYMENTS = "stripe" takes no money.
export function simulatedOn(env) { return !stripeOn(env) && env.ALLOW_SIMULATED_PAYMENTS === "yes"; }
// Live card payments only when STRIPE_LIVE = "yes" is set on purpose (deploy with --var STRIPE_LIVE:yes).
export function liveOn(env) { return !!env && env.STRIPE_LIVE === "yes"; }

function key(env) {
  const k = env.STRIPE_SECRET_KEY;
  if (!k) fail(503, "Card payments aren't set up yet.");
  // Live keys only with STRIPE_LIVE = "yes"; test keys only without it, so the two never mix by accident
  if (liveOn(env)) { if (!/^(sk|rk)_live_/.test(k)) fail(503, "The Door Men is set to live payments but the Stripe key isn't a live key."); }
  else if (!/^(sk|rk)_test_/.test(k)) fail(503, "The Door Men only accepts Stripe test keys unless STRIPE_LIVE is \"yes\".");
  return k;
}

// {a:{b:1}, c:[x,y]} -> a[b]=1&c[0]=x&c[1]=y
export function encode(obj, prefix, out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const name = prefix ? `${prefix}[${k}]` : k;
    if (Array.isArray(v)) v.forEach((item, i) => typeof item === "object" ? encode(item, `${name}[${i}]`, out) : out.append(`${name}[${i}]`, String(item)));
    else if (typeof v === "object") encode(v, name, out);
    else out.append(name, String(v));
  }
  return out;
}

export async function stripe(env, method, path, params, { account, idempotencyKey } = {}) {
  const headers = { authorization: `Bearer ${key(env)}`, "stripe-version": "2025-03-31.basil" };
  if (account) headers["stripe-account"] = account;
  if (idempotencyKey) headers["idempotency-key"] = idempotencyKey;
  let url = API + path, body;
  if (params && method === "GET") url += "?" + encode(params);
  else if (params) { body = encode(params); headers["content-type"] = "application/x-www-form-urlencoded"; }
  const r = await fetch(url, { method, headers, body });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.log("stripe error", path, r.status, data.error && data.error.code);
    fail(502, "The payment service didn't accept that. Please try again.");
  }
  return data;
}

// Webhook signature: header "t=...,v1=..." ; HMAC-SHA256 of `${t}.${body}` with the endpoint secret
export async function verifyWebhook(env, req, bodyText, toleranceSec = 300) {
  const secret = env.STRIPE_WEBHOOK_SECRET;
  if (!secret) fail(503, "Webhook secret not set.");
  const sig = req.headers.get("stripe-signature") || "";
  const parts = Object.fromEntries(sig.split(",").map((p) => p.split("=")).filter((p) => p.length === 2).map(([k, v]) => [k, v]));
  const v1s = sig.split(",").filter((p) => p.startsWith("v1=")).map((p) => p.slice(3));
  const t = Number(parts.t);
  if (!t || !v1s.length) fail(400, "Bad signature.");
  if (Math.abs(Date.now() / 1000 - t) > toleranceSec) fail(400, "Old signature.");
  const expected = await hmac(secret, `${t}.${bodyText}`);
  if (!v1s.some((v) => v.length === expected.length && timingSafe(v, expected))) fail(400, "Bad signature.");
  return JSON.parse(bodyText);
}
export async function hmac(secret, msg) {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, enc.encode(msg)));
}
function timingSafe(a, b) { let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
