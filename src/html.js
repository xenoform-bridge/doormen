// Server-rendered HTML. html`...` escapes every value unless it is already html (or raw()).
// Look: the Possession Day brand system applied to The Door Men (Archivo Black + Inter, ink / paper / warm, one orange).
import { HttpError } from "./lib.js";

class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Safe(String(s));
export const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const part = (v) => v == null || v === false ? "" : v instanceof Safe ? v.s : Array.isArray(v) ? v.map(part).join("") : esc(v);

export function html(strings, ...vals) {
  let out = strings[0];
  for (let i = 0; i < vals.length; i++) out += part(vals[i]) + strings[i + 1];
  return new Safe(out);
}
// A headline with the brand's gold full stop (or question mark)
export function headline(text, tag = "h1") {
  const t = String(text).replace(/[.?!]\s*$/, "");
  const mark = /\?\s*$/.test(String(text)) ? "?" : ".";
  return raw(`<${tag}>${esc(t)}<span class="dot">${mark}</span></${tag}>`);
}

export const CSP = "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self'; form-action 'self' https://checkout.stripe.com https://connect.stripe.com; base-uri 'none'; frame-ancestors 'none'";
const FONTS = "https://fonts.googleapis.com/css2?family=Archivo+Black&family=Inter:wght@400;500;600;700&display=swap";

function navFor(user) {
  if (!user) return html`<a href="/jobs/new">Post a job</a><a href="/for-trades">For trades</a><a class="btn sm solid" href="/signin">Sign in</a>`;
  const out = html`<form method="post" action="/signout" class="inline"><button class="btn sm ghost" type="submit">Sign out</button></form>`;
  const up = html`<a href="/updates" class="updates-link">Updates${user.unread ? html` <span class="count">${user.unread}</span>` : ""}</a>`;
  if (user.role === "admin") return html`${up}<a href="/desk">Desk</a><a href="/desk/tickets">Tickets</a><a href="/desk/trades">Trades</a><a href="/desk/reports">Reports</a>${out}`;
  if (user.role === "contractor") return html`${up}<a href="/work">Find work</a><a href="/my">My jobs</a><a href="/profile">Profile</a>${out}`;
  return html`${up}<a href="/jobs/new">Post a job</a><a href="/my">My jobs</a>${out}`;
}

export function page({ title, body, user = null, status = 200, headers = {}, bare = false }) {
  const doc = html`<!doctype html>
<html lang="en-CA">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#1F2D25">
<title>${title} · The Door Men</title>
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="${FONTS}">
<link rel="stylesheet" href="/styles.css">
<link rel="manifest" href="/site.webmanifest">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/icon-192.png">
<script src="/app.js" defer></script>
</head>
<body>
${bare ? "" : html`<header class="top"><div class="wrap">
  <a class="brand" href="${user ? (user.role === "admin" ? "/desk" : "/my") : "/"}"><span class="mark" aria-hidden="true"></span><b>The Door Men</b></a>
  ${user && user.unread ? html`<a class="bell" href="/updates" aria-label="${user.unread} new updates">${user.unread}</a>` : ""}<button class="menubtn" type="button" data-menu aria-label="Menu" aria-expanded="false"><span></span></button>
  <nav class="menu" id="menu">${navFor(user)}</nav>
</div></header>`}
<main class="wrap">${user && user.role !== "admin" ? html`<div class="installbar" data-install hidden><span>Put The Door Men on your home screen<span data-install-tip hidden>: tap Share, then <b>Add to Home Screen</b></span>.</span><span class="chips"><button class="btn sm solid" type="button" data-install-go hidden>Add it</button><button class="btn sm ghost" type="button" data-install-no>Not now</button></span></div>` : ""}${body}</main>
${bare ? "" : html`<footer class="foot"><div class="wrap">
  <p><b>The Door Men</b> · Edmonton, Alberta · One door for every job<span class="dot">.</span></p>
  <p class="fine">Customers pay The Door Men for each stage; we hold it and pay the contractor when the stage is approved. We run the bids, the agreement and the record of every conversation. We're neutral between customer and contractor, and not the general contractor. <a href="/how">How it works</a> · <a href="/terms">Payment terms</a> · <a href="/privacy">Privacy and terms</a></p>
</div></footer>`}
</body>
</html>`;
  const h = { "content-type": "text/html; charset=utf-8", "x-content-type-options": "nosniff", "referrer-policy": "strict-origin-when-cross-origin", "cache-control": "no-store", "content-security-policy": CSP, ...headers };
  return new Response(String(doc), { status, headers: h });
}

export function errorPage(e, user = null) {
  const status = e instanceof HttpError ? e.status : 500;
  const msg = e instanceof HttpError ? e.message : "Something went wrong. Please try again.";
  if (!(e instanceof HttpError)) console.log("error", e && e.stack || e);
  return page({ user, status, title: "Sorry", body: html`<section class="card narrow">${headline("Sorry")}<p>${msg}</p><p><a class="btn" href="javascript:history.back()">Go back</a> <a href="/">Start page</a></p></section>` });
}

// ---------- small shared pieces ----------
export const money = (c) => (c < 0 ? "-$" : "$") + (Math.abs(c) / 100).toFixed(2).replace(/\.00$/, "").replace(/\B(?=(\d{3})+(?!\d))/g, ",");
export const STATUS_WORDS = {
  open: "Taking bids", awarded: "Signing the agreement", active: "Work under way", complete: "Done, reviews open", closed: "Loop closed", cancelled: "Cancelled",
  pending: "Not funded yet", funding: "Payment started", funded: "Funded, held", submitted: "Contractor says done", approved: "Approved", released: "Paid out", disputed: "On hold: ticket open", refunded: "Refunded",
  submitted_bid: "Bid in", withdrawn: "Withdrawn", accepted: "Accepted", declined: "Declined",
  drafted: "Waiting for your approval", with_desk: "With The Door Men", sent: "Sent to both sides", agreed: "Agreed", applied: "Waiting for vetting", approved_trade: "Vetted", paused: "Paused",
};
export const tag = (status, cls = status) => html`<span class="st ${cls}">${STATUS_WORDS[status] || status}</span>`;

// Seats in the loop (XENOloop): a letter and a colour for each kind of person, shown as a key on every chat
export const SEATS = {
  customer: { letter: "C", name: "Customer", color: "#B5552B" },
  contractor: { letter: "K", name: "Contractor", color: "#1F5FA8" },
  admin: { letter: "D", name: "The Door Men", color: "#1F2D25" },
};
export const seat = (role) => { const s = SEATS[role] || SEATS.admin; return html`<span class="seat" style="background:${s.color}" title="${s.name}">${s.letter}</span>`; };
export const seatKey = (roles = ["customer", "contractor", "admin"]) => html`<p class="seatkey">${roles.map((r) => html`<span>${seat(r)} ${SEATS[r].name}</span>`)}</p>`;
