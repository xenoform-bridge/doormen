// "Your next step": one line at the top of every job saying what this person should do now, with the button.
// Each person sees only their own next step; nothing here reveals anything their role can't already see.
import { html, money } from "./html.js";
import { day, when } from "./lib.js";
import { AUTO_APPROVE_DAYS } from "./money.js";
import { biddingClosed } from "./bids.js";

const box = (text, link = null, label = null) => html`<section class="nextstep" id="next"><p class="label">Your next step</p><p>${text}</p>${link ? html`<a class="btn hi" href="${link}">${label}</a>` : ""}</section>`;

export async function nextStep(env, user, job, role, { bids = [], mine = null, a = null, ms = [], tickets = [], myReview = null, proposal = null }) {
  if (job.status === "awarded" && proposal && (role === "customer" || role === "contractor")) {
    if (proposal.proposed_by !== role) return box(`The ${proposal.proposed_by} proposed a change to the stages and dates. Accept it, keep the current one, or send back your own.`, "#schedule", "See the change");
    return box(`Your change to the stages and dates is waiting for the ${role === "customer" ? "contractor" : "customer"}. You can both sign once it's answered.`, "#schedule", "See it");
  }
  const id = job.id;
  const qs = (await env.DB.prepare("SELECT COUNT(*) n FROM job_questions WHERE job_id = ? AND answer IS NULL").bind(id).first()).n;
  // a proposal from The Door Men waiting for this person's answer comes first
  if (role === "customer" || role === "contractor") {
    for (const t of tickets.filter((t) => t.status === "sent")) {
      const mineAns = await env.DB.prepare("SELECT 1 FROM ticket_answers WHERE ticket_id = ? AND party = ?").bind(t.id, role).first();
      if (!mineAns) return box(`The Door Men sent a proposal on ticket #${t.id}. Read it and accept or decline.`, `/tickets/${t.id}`, "Read the proposal");
    }
  }
  const signed = (p) => a && a.sigs.some((s) => s.party === p);
  const stage = (st) => ms.find((m) => m.status === st);
  const next = ms.find((m) => ["pending", "funding"].includes(m.status) && ms.filter((x) => x.seq < m.seq).every((x) => ["released", "approved", "refunded"].includes(x.status)));
  const busy = ms.some((m) => ["funding", "funded", "submitted", "disputed"].includes(m.status));

  if (role === "customer") {
    if (job.status === "open") {
      if (qs) return box(`A contractor asked ${qs === 1 ? "a question" : qs + " questions"}. Your answer goes to every bidder.`, "#questions", "Answer");
      const live = bids.filter((b) => b.status === "submitted");
      if (live.length) return box(`You have ${live.length} bid${live.length === 1 ? "" : "s"}. Compare them and choose one${biddingClosed(job) ? "" : `, or wait for more until ${day(job.bids_close_at)}`}.`, "#bids", "Compare bids");
      return box(biddingClosed(job) ? "Bidding closed with no bids. Give it 7 more days, or change the job so it reaches more trades." : `Waiting for bids. Most jobs get their first within two days. Bids close ${when(job.bids_close_at)}.`, biddingClosed(job) ? "#manage" : null, "See options");
    }
    if (job.status === "awarded") return signed("customer") ? box("You've signed. Waiting for the contractor to sign the agreement.") : box("Check the stages and dates, then read the agreement and sign it to get started.", "#schedule", "Check and sign");
    if (job.status === "active") {
      const s = stage("submitted"); if (s) return box(`Stage ${s.seq} (${s.title}) is done. Check the photos and approve it, or tell us something's not right. It's approved automatically ${AUTO_APPROVE_DAYS} days after it was marked done.`, "#money", "Check stage " + s.seq);
      const f = stage("funded"); if (f) return box(`Stage ${f.seq} (${f.title}) is funded and held. The contractor is working on it.`);
      if (stage("disputed")) return box("A ticket is open. The Door Men is working on a proposal for both of you. The stage's money stays held.", "#tickets", "See the ticket");
      if (next && !busy) return box(`Fund stage ${next.seq} (${next.title}, ${money(next.amount_cents)}) so the contractor can start it.`, "#money", "Fund stage " + next.seq);
    }
    if (job.status === "complete" && !myReview) return box("Every stage is paid. Leave a review to close the loop.", "#review", "Leave a review");
    if (job.status === "closed") return box("All done. The agreement, photos and every message stay here for your records.");
    return "";
  }
  if (role === "contractor") {
    if (job.status === "awarded") return signed("contractor") ? box("You've signed. Waiting for the customer to sign.") : box("You won this job. Check the stages and dates, then read the agreement and sign it.", "#schedule", "Check and sign");
    if (job.status === "active") {
      const f = stage("funded"); if (f) return box(`Stage ${f.seq} (${f.title}) is funded. Do the work, then mark it done with photos.`, "#money", "Mark it done");
      const s = stage("submitted"); if (s) return box(`Waiting for the customer to approve stage ${s.seq}. If they don't answer, it's approved automatically ${AUTO_APPROVE_DAYS} days after you marked it done.`);
      const ap = stage("approved"); if (ap) return box(`Stage ${ap.seq} is approved. Connect payouts and it's paid to you straight away.`, "/profile#payouts", "Connect payouts");
      if (stage("disputed")) return box("A ticket is open. The Door Men is working on a proposal for both of you.", "#tickets", "See the ticket");
      if (next && !busy) return box(`Waiting for the customer to fund stage ${next.seq}. Don't start it until it shows "Funded, held".`, "#money", "Ask them to fund it");
    }
    if (job.status === "complete" && !myReview) return box("Every stage is paid. Leave a review of the customer to close the loop.", "#review", "Leave a review");
    if (job.status === "closed") return box("All done. Everything stays here for your records.");
    return "";
  }
  if (role === "bidder" && job.status === "open") {
    const c = await env.DB.prepare("SELECT status FROM contractors WHERE user_id = ?").bind(user.id).first();
    if (c && c.status !== "approved") return box("You can bid once our office has vetted you. Send your ID, insurance and WCB.", "/profile", "Send your checks");
    if (biddingClosed(job)) return box("Bidding on this job has closed.");
    if (mine && mine.status === "submitted") return box(`Your bid of ${money(mine.total_cents)} is in. You can change it until the customer chooses. Bids close ${day(job.bids_close_at)}.`);
    return box(`Look at the photos, ask a question if you need to, then send your bid by ${day(job.bids_close_at)}.`, "#bids", "Bid on this job");
  }
  if (role === "admin") {
    const t = tickets.find((t) => ["open", "drafted", "declined"].includes(t.status));
    if (t) return box(`Ticket #${t.id} needs your approval before anything goes to either side.`, `/tickets/${t.id}`, "Review the draft");
  }
  return "";
}
