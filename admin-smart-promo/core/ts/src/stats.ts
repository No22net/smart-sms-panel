// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// Experiments (holdout + A/B) and the campaign simulator. Pure functions.

/** FNV-1a 32-bit. Not cryptographic: only used for stable, even bucketing. */
export function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Stable value in [0, 10000) for (campaign, customer): no random draw needs to be stored. */
export function bucket10k(campaignId: string, customerId: string, salt = ''): number {
  return fnv1a(`${salt}|${campaignId}|${customerId}`) % 10000;
}

export interface Variant {
  id: string;
  weight: number; // relative weight
}

export type Assignment = { group: 'holdout' } | { group: 'treated'; variant: string };

/** holdoutPercent in [0, 50]. Variants split the treated group by weight. */
export function assign(campaignId: string, customerId: string, opts: { holdoutPercent?: number; variants?: Variant[] } = {}): Assignment {
  const hp = Math.min(50, Math.max(0, opts.holdoutPercent ?? 0));
  if (bucket10k(campaignId, customerId, 'holdout') < hp * 100) return { group: 'holdout' };
  const variants = opts.variants?.length ? opts.variants : [{ id: 'A', weight: 1 }];
  const total = variants.reduce((s, v) => s + v.weight, 0);
  let x = (bucket10k(campaignId, customerId, 'variant') / 10000) * total;
  for (const v of variants) {
    if (x < v.weight) return { group: 'treated', variant: v.id };
    x -= v.weight;
  }
  return { group: 'treated', variant: (variants[variants.length - 1] as Variant).id };
}

export interface Arm {
  n: number; // people
  converted: number; // people who ordered
}

export interface Comparison {
  rateA: number;
  rateB: number;
  lift: number; // rateA - rateB (absolute)
  ci95: [number, number];
  z: number;
  pValue: number;
  significant: boolean;
  enough: boolean; // rule of thumb: >= 5 successes and failures in each arm
}

function normCdf(x: number): number {
  // Abramowitz-Stegun 7.1.26 via erf approximation
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return x >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

/** Two-proportion z-test (A minus B). Use for treated-vs-holdout uplift and for A/B variants. */
export function compareProportions(a: Arm, b: Arm): Comparison {
  const pa = a.n ? a.converted / a.n : 0;
  const pb = b.n ? b.converted / b.n : 0;
  const diff = pa - pb;
  const pooled = a.n + b.n ? (a.converted + b.converted) / (a.n + b.n) : 0;
  const sePooled = Math.sqrt(pooled * (1 - pooled) * (1 / (a.n || 1) + 1 / (b.n || 1)));
  const z = sePooled > 0 ? diff / sePooled : 0;
  const p = 2 * (1 - normCdf(Math.abs(z)));
  const se = Math.sqrt((pa * (1 - pa)) / (a.n || 1) + (pb * (1 - pb)) / (b.n || 1));
  const enough = a.converted >= 5 && a.n - a.converted >= 5 && b.converted >= 5 && b.n - b.converted >= 5;
  return {
    rateA: pa,
    rateB: pb,
    lift: diff,
    ci95: [diff - 1.96 * se, diff + 1.96 * se],
    z,
    pValue: p,
    significant: enough && p < 0.05,
    enough,
  };
}

export interface SimulationInput {
  audience: number;
  segments: number;
  costPerSegment: number;
  avgDiscount: number; // average discount per redeemed coupon (use computeDiscount on a typical cart)
  avgOrderValue: number;
  /** share of recipients expected to redeem. Use a past campaign when you have one. */
  redeemRate: number;
  /** share of redemptions that would NOT have bought anyway (0-1). Measure it with a holdout. */
  incrementalShare: number;
  /** gross margin on revenue (0-1); default 1 = compare revenue only */
  margin?: number;
}

export interface SimulationResult {
  smsCost: number;
  redemptions: number;
  discountCost: number;
  incrementalRevenue: number;
  subsidisedRevenue: number; // revenue that would have happened anyway, now discounted
  netEffect: number; // incrementalRevenue*margin - smsCost - discountCost
  breakEvenIncrementalShare: number | null;
}

export function simulate(i: SimulationInput): SimulationResult {
  const margin = i.margin ?? 1;
  const smsCost = i.audience * i.segments * i.costPerSegment;
  const redemptions = i.audience * i.redeemRate;
  const discountCost = redemptions * i.avgDiscount;
  const incrementalRevenue = redemptions * i.incrementalShare * i.avgOrderValue;
  const subsidised = redemptions * (1 - i.incrementalShare) * i.avgOrderValue;
  const perShare = redemptions * i.avgOrderValue * margin;
  return {
    smsCost: r2(smsCost),
    redemptions: r2(redemptions),
    discountCost: r2(discountCost),
    incrementalRevenue: r2(incrementalRevenue),
    subsidisedRevenue: r2(subsidised),
    netEffect: r2(incrementalRevenue * margin - smsCost - discountCost),
    breakEvenIncrementalShare: perShare > 0 ? r2((smsCost + discountCost) / perShare) : null,
  };
}

const r2 = (n: number) => Math.round(n * 100) / 100;
