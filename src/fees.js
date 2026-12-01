// The Door Men's fee. One place, pure functions, so every bid, agreement, payout and report agrees.
//
// From the platform brief (Sep 29 2026), a proposal until Roxanne confirms it:
// - A percentage of each job, in tiers: 5% of the first $5,000, 3% of the part from $5,000 to $50,000,
//   1.5% of the part above $50,000.
// - It comes out of the contractor's payout (like a commission). The customer pays exactly the agreed price.
// - It is spread over the milestones in proportion to their amounts, so each release carries its own share
//   and the shares always add up to the job's fee.
// - GST (5%) is added on the fee once The Door Men has a GST number (env DOORMEN_GST_NUMBER).
// - A scope change agreed through a ticket re-prices the fee on the new job total; the difference rides on the
//   change-order milestone.
export const TIERS = Object.freeze([
  { upTo: 500000, bps: 500 },
  { upTo: 5000000, bps: 300 },
  { upTo: Infinity, bps: 150 },
]);
export const GST_BPS = 500;

const roundCents = (x) => Math.floor(x + 0.5 + 1e-9);

/** Fee in cents on a job total in cents. */
export function jobFee(totalCents) {
  if (!Number.isInteger(totalCents) || totalCents < 0) throw new Error("bad total");
  let fee = 0, from = 0;
  for (const t of TIERS) {
    if (totalCents <= from) break;
    const part = Math.min(totalCents, t.upTo) - from;
    fee += (part * t.bps) / 10000;
    from = t.upTo;
  }
  return roundCents(fee);
}

/** Spread the job fee over milestone amounts. Largest-remainder, so the parts add up exactly. */
export function splitFee(amounts) {
  if (!amounts.length) return [];
  for (const a of amounts) if (!Number.isInteger(a) || a < 1) throw new Error("bad milestone");
  const total = amounts.reduce((s, a) => s + a, 0);
  const fee = jobFee(total);
  const exact = amounts.map((a) => (fee * a) / total);
  const out = exact.map(Math.floor);
  let left = fee - out.reduce((s, a) => s + a, 0);
  const order = exact.map((x, i) => [x - Math.floor(x), i]).sort((p, q) => q[0] - p[0] || p[1] - q[1]);
  for (let k = 0; left > 0; k++, left--) out[order[k % order.length][1]]++;
  return out;
}

/** What a milestone release pays out. gst: whether GST is charged on the fee. */
export function payout(amountCents, feeCents, { gst = false } = {}) {
  const feeGst = gst ? roundCents((feeCents * GST_BPS) / 10000) : 0;
  return { amount: amountCents, fee: feeCents, feeGst, toContractor: amountCents - feeCents - feeGst };
}

/** The fee on a change order: the fee on the new total minus the fee already on the old total (never below 0). */
export function changeFee(oldTotalCents, deltaCents) {
  const newTotal = oldTotalCents + deltaCents;
  if (newTotal < 0) throw new Error("bad change");
  return Math.max(0, jobFee(newTotal) - jobFee(oldTotalCents));
}

/** Plain words for the fee, for contractors. */
export function feeText({ whose = "your" } = {}) {
  return `The Door Men's fee comes out of ${whose} payout: 5% of the first $5,000 of a job, 3% of the part up to $50,000, and 1.5% above that.`;
}

// Holding money (from the brief): a processor can only hold a payment for so long before it must pay out, and
// Alberta's lien holdback runs 60 days past completion. So customers fund ONE milestone at a time, just before
// it starts, and each milestone should be finishable within MAX_MILESTONE_DAYS. Longer stages need a real
// trust account first (open question for the lawyer).
export const MAX_MILESTONE_DAYS = 30;
