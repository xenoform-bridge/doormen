// Who can see what on a job. One place.
//  admin      The Door Men: everything
//  customer   the customer who posted it
//  contractor the contractor whose bid was accepted
//  bidder     any vetted contractor while the job takes bids (no street address, no customer contact details)
import { fail } from "./lib.js";

export async function jobById(env, id) {
  const j = await env.DB.prepare("SELECT * FROM jobs WHERE id = ?").bind(Number(id) || 0).first();
  if (!j) fail(404, "We couldn't find that job.");
  return j;
}

export async function awardedContractor(env, job) {
  if (!job.awarded_bid_id) return null;
  const b = await env.DB.prepare("SELECT contractor_id FROM bids WHERE id = ?").bind(job.awarded_bid_id).first();
  return b ? b.contractor_id : null;
}

export async function roleOn(env, user, job) {
  if (!user) return null;
  if (user.role === "admin") return "admin";
  if (user.role === "customer" && job.customer_id === user.id) return "customer";
  if (user.role === "contractor") {
    if ((await awardedContractor(env, job)) === user.id) return "contractor";
    if (job.status === "open") {
      const c = await env.DB.prepare("SELECT status FROM contractors WHERE user_id = ?").bind(user.id).first();
      if (c && (c.status === "approved" || c.status === "applied")) return "bidder";   // applied: can look and ask, bids once vetted
      const mine = await env.DB.prepare("SELECT id FROM bids WHERE job_id = ? AND contractor_id = ?").bind(job.id, user.id).first();
      if (mine) return "bidder";
    }
  }
  return null;
}

export async function mustRole(env, user, job, ...allowed) {
  const r = await roleOn(env, user, job);
  if (!r || (allowed.length && !allowed.includes(r))) fail(user ? 403 : 401, user ? "You don't have access to that job." : "Please sign in first.");
  return r;
}
