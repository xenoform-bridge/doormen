// The Door Men: Cloudflare Worker. Bidding platform for Edmonton homes and businesses.
//   /                 start page                 /for-trades  contractors        /how, /privacy
//   /signup /signin   accounts                   /jobs/new    post a job (photos from the phone)
//   /my               my jobs                    /work        contractor job board
//   /jobs/:id         everything about one job: bids, agreement + e-sign, money per stage, the loop, contacts, tickets
//   /tickets/:id      a resolution ticket        /stages/:id/...  fund, mark done, approve, refund
//   /desk...          The Door Men's desk: approvals, vetting, reports
//   /stripe/webhook   Stripe events              /files/:id   photos and documents (access-checked)
//   /updates          what's new for me          /forgot, /reset/:token  choose a new password
// A daily run (cron in wrangler.toml) reminds customers about finished stages and approves them after 7 days.
import { HttpError, currentUser, redirect, siteUrl } from "./lib.js";
import { errorPage } from "./html.js";
import * as auth from "./auth.js";
import * as jobs from "./jobs.js";
import * as bids from "./bids.js";
import * as agreement from "./agreement.js";
import * as moneyMod from "./money.js";
import * as loop from "./loop.js";
import * as tickets from "./tickets.js";
import * as contractors from "./contractors.js";
import * as deskMod from "./desk.js";
import { serveFile } from "./files.js";
import { need } from "./auth.js";
import { termsPage } from "./terms.js";
import * as tools from "./jobtools.js";
import * as schedule from "./schedule.js";
import { unreadCount, updatesPage, emailChoice } from "./notify.js";

export async function handle(req, env, ctx) {
  const url = new URL(req.url);
  const p = url.pathname, M = req.method;
  let user = null;
  try {
    if (M !== "GET" && M !== "HEAD") {
      if (p === "/stripe/webhook" && M === "POST") return await moneyMod.webhook(req, env);
      const origin = req.headers.get("origin");
      if (origin && origin !== url.origin) return new Response("Cross-site request blocked.", { status: 403 });
    }
    if (env.ASSETS && M === "GET" && /^\/(styles\.css|app\.js|sw\.js|favicon\.svg|site\.webmanifest|icon-\d+\.png|img\/.+)$/.test(p)) return env.ASSETS.fetch(req);
    user = await currentUser(env, req);
    if (user) user.unread = await unreadCount(env, user.id);
    const site = siteUrl(env, req);
    const G = M === "GET", P = M === "POST";
    let m;
    if (G && p === "/") return user ? redirect(user.role === "admin" ? "/desk" : "/my") : jobs.home(user);
    if (G && p === "/for-trades") return jobs.forTrades(user);
    if (G && p === "/how") return jobs.howPage(user);
    if (G && p === "/privacy") return jobs.privacyPage(user);
    if (G && p === "/terms") return termsPage(user);
    if (G && p === "/signin") return auth.signinPage({ next: url.searchParams.get("next") || "" });
    if (P && p === "/signin") return await auth.signin(req, env);
    if (G && p === "/signup") return auth.signupPage(url.searchParams.get("as") === "contractor" ? "contractor" : "customer");
    if (P && p === "/signup") return await auth.signup(req, env);
    if (P && p === "/signout") return await auth.signout(req, env, user);
    if (P && p === "/setup") return await auth.setup(req, env);
    if (G && p === "/forgot") return auth.forgotPage();
    if (P && p === "/forgot") return await auth.forgot(req, env);
    if ((m = p.match(/^\/reset\/([a-f0-9]{64})$/))) return G ? await auth.resetPage(env, m[1]) : await auth.reset(req, env, m[1]);
    // a visitor can post a job and make their account in the same form
    if (!user && G && p === "/jobs/new") return jobs.newJobPage(null);
    if (!user && P && p === "/jobs") return await jobs.createJob(req, env, null);

    if (!user) return redirect("/signin?next=" + encodeURIComponent(p + url.search));
    if (G && (m = p.match(/^\/files\/(\d+)$/))) return await serveFile(env, user, m[1]);
    if (G && p === "/updates") return await updatesPage(env, user, { saved: url.searchParams.has("saved") });
    if (P && p === "/updates/email") return await emailChoice(req, env, user);
    if (P && (m = p.match(/^\/questions\/(\d+)\/answer$/))) return await tools.answerQuestion(req, env, user, m[1]);
    if (G && p === "/jobs/new") { if (user.role !== "customer") return redirect(user.role === "contractor" ? "/work" : "/desk"); return jobs.newJobPage(user); }
    if (P && p === "/jobs") return await jobs.createJob(req, env, need(user, "customer"));
    if (G && p === "/my") return await jobs.myJobs(env, need(user, "customer", "contractor"));
    if (G && p === "/work") return await jobs.workBoard(env, need(user, "contractor"), url.searchParams);
    if ((m = p.match(/^\/jobs\/(\d+)(\/[a-z]+(?:\/new)?)?$/))) {
      const [, id, sub = ""] = m;
      if (G && !sub) return await jobs.jobPage(env, user, id, url.searchParams);
      if (P && sub === "/bid") {
        try { return await bids.submitBid(req, env, need(user, "contractor"), id); }
        catch (e) { if (e.draft) return await jobs.jobPage(env, user, id, url.searchParams, { bidError: e.message, bidDraft: e.draft }); throw e; }
      }
      if (P && sub === "/questions") return await tools.ask(req, env, user, id);
      if (G && sub === "/edit") return await tools.editPage(env, user, id);
      if (P && sub === "/edit") return await tools.saveEdit(req, env, user, id);
      if (P && sub === "/extend") return await tools.extend(req, env, user, id);
      if (P && sub === "/cancel") return await tools.cancel(req, env, user, id);
      if (P && sub === "/withdraw") return await bids.withdrawBid(req, env, need(user, "contractor"), id);
      if (P && sub === "/award") return await bids.award(req, env, need(user, "customer"), id);
      if (P && sub === "/sign") {
        try { return await agreement.sign(req, env, user, id); }
        catch (e) { if (e.signTyped != null) return await jobs.jobPage(env, user, id, url.searchParams, { signError: e.message, signTyped: e.signTyped }); throw e; }
      }
      if (P && sub === "/schedule") {
        try { return await schedule.propose(req, env, user, id); }
        catch (e) { if (e.scheduleDraft) return await jobs.jobPage(env, user, id, url.searchParams, { scheduleError: e.message, scheduleDraft: e.scheduleDraft }); throw e; }
      }
      if (P && sub === "/messages") return await loop.postMessage(req, env, user, id);
      if (P && sub === "/contacts") return await loop.addContact(req, env, user, id);
      if (P && sub === "/photos") return await jobs.addPhotos(req, env, user, id);
      if (P && sub === "/review") return await jobs.review(req, env, user, id);
      if (G && sub === "/tickets/new") return await tickets.newTicketPage(env, user, id, url.searchParams.get("stage"));
      if (P && sub === "/tickets") return await tickets.openTicket(req, env, user, id, ctx);
    }
    if (P && (m = p.match(/^\/jobs\/(\d+)\/schedule\/(accept|decline)$/))) return m[2] === "accept" ? await schedule.accept(req, env, user, m[1], agreement.createAgreement) : await schedule.decline(req, env, user, m[1]);
    if ((m = p.match(/^\/stages\/(\d+)\/(fund|done|approve|refund|nudge)$/)) && P) {
      const [, id, act] = m;
      if (act === "fund") return await moneyMod.fund(req, env, user, id, site);
      if (act === "done") return await moneyMod.markDone(req, env, user, id);
      if (act === "approve") return await moneyMod.approve(req, env, user, id);
      if (act === "refund") return await moneyMod.refund(req, env, need(user, "admin"), id);
      if (act === "nudge") return await moneyMod.nudge(req, env, user, id);
    }
    if ((m = p.match(/^\/pay\/(\d+)$/))) return G ? await moneyMod.testPayPage(env, user, m[1]) : await moneyMod.testPay(req, env, user, m[1]);
    if ((m = p.match(/^\/tickets\/(\d+)(?:\/(send|answer|redraft))?$/))) {
      const [, id, act] = m;
      if (G && !act) return await tickets.ticketPage(env, user, id);
      if (P && act === "send") return await tickets.sendResolution(req, env, need(user, "admin"), id);
      if (P && act === "redraft") return await tickets.redraft(req, env, need(user, "admin"), id);
      if (P && act === "answer") return await tickets.answer(req, env, user, id);
    }
    if (G && (m = p.match(/^\/trades\/(\d+)$/))) return await contractors.publicProfile(env, user, Number(m[1]));
    if (p === "/profile" || p.startsWith("/profile/")) {
      need(user, "contractor");
      if (G && p === "/profile") return await contractors.profilePage(env, user, { welcome: url.searchParams.has("welcome") });
      if (P && p === "/profile") return await contractors.saveProfile(req, env, user);
      if (P && p === "/profile/docs") return await contractors.addDoc(req, env, user);
      if (P && p === "/profile/payouts") return await contractors.connectPayouts(req, env, user, site);
      if (G && p === "/profile/payouts/back") return await contractors.payoutsBack(env, user);
    }
    if (p === "/desk" || p.startsWith("/desk/")) {
      need(user, "admin");
      if (G && p === "/desk") return await deskMod.desk(env, user);
      if (G && p === "/desk/tickets") return await tickets.deskTickets(env, user);
      if (G && p === "/desk/trades") return await deskMod.trades(env, user);
      if (G && p === "/desk/reports") return await deskMod.reports(env, user);
      if (P && (m = p.match(/^\/desk\/docs\/(\d+)$/))) return await deskMod.setDoc(req, env, user, m[1]);
      if (P && (m = p.match(/^\/desk\/trades\/(\d+)$/))) return await deskMod.setTrade(req, env, user, m[1]);
      if (P && p === "/desk/reset") return await deskMod.resetFor(req, env, user);
    }
    throw new HttpError(404, "We couldn't find that page.");
  } catch (e) {
    if (e instanceof HttpError && e.status === 401 && M === "GET") return redirect("/signin?next=" + encodeURIComponent(p));
    return errorPage(e, user);
  }
}

// Daily: stage reminders (day 3 and 6), approval after 7 days with no answer and no ticket, and late stages flagged
export async function scheduled(event, env, ctx) {
  const work = Promise.all([
    moneyMod.dailyStages(env).catch((e) => console.log("daily run failed", e && e.message)),
    schedule.dailySchedule(env).catch((e) => console.log("late-stage check failed", e && e.message)),
  ]);
  if (ctx && ctx.waitUntil) ctx.waitUntil(work); else await work;
}

export default { fetch: (req, env, ctx) => handle(req, env, ctx), scheduled };
