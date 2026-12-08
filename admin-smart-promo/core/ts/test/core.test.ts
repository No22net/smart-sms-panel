import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vec } from './vec';
import * as codes from '../src/codes';
import { analyse } from '../src/segments';
import { normaliseIranMobile, maskPhone, toLocalIran, toAsciiDigits } from '../src/phone';
import { computeDiscount, validateOffer, describeOffer } from '../src/offers';
import { isWithin, nextOpening, nextAllowedSend, allowedFromQuiet, validateRules, describeWindows } from '../src/windows';
import { validateCoupon, checkFormat } from '../src/coupon';
import { buildProfile } from '../src/analytics';
import { render, ensureOptOut, unknownPlaceholders } from '../src/template';
import { assign, bucket10k, compareProportions, simulate } from '../src/stats';
import type { Coupon } from '../src/types';

test('codes: check characters match the Python reference', () => {
  const v = vec('codes');
  for (const c of v.cases) {
    assert.equal(codes.checkChar(c.body), c.check, c.body);
    assert.equal(codes.format(c.raw), c.display);
    assert.equal(codes.format(c.raw, 'GOL'), c.displayPrefixed);
    assert.ok(codes.verify(c.display), c.display);
    assert.ok(codes.verify(c.displayPrefixed, 'GOL'), c.displayPrefixed);
    assert.ok(codes.verify(c.display.toLowerCase().replace(/-/g, ' ')));
  }
  for (const bad of v.invalid) assert.equal(codes.verify(bad), false, `should be invalid: ${bad}`);
  for (const n of v.normalise) assert.equal(codes.normalise(n.in, n.prefix), n.out);
});

test('codes: generation uses the alphabet, is unique and verifies', () => {
  const list = codes.generateMany(500, { prefix: 'GOL' });
  assert.equal(new Set(list).size, 500);
  for (const c of list) {
    assert.match(c, /^GOL-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]$/);
    assert.ok(codes.verify(c, 'GOL'));
  }
  assert.throws(() => codes.generateRaw(5));
  // deterministic RNG proves low-5-bit mapping
  assert.equal(codes.generateRaw(6, (n) => new Uint8Array(n).fill(0)).slice(0, 6), '222222');
});

test('segments: GSM-7 vs UCS-2 and multipart limits match the Python reference', () => {
  for (const c of vec('segments').cases) {
    const r = analyse(c.text);
    assert.deepEqual(
      { e: r.encoding, u: r.units, s: r.segments, a: r.singleLimit, b: r.multipartLimit, l: r.unitsLeftInLastSegment },
      { e: c.encoding, u: c.units, s: c.segments, a: c.singleLimit, b: c.multipartLimit, l: c.unitsLeft },
      JSON.stringify(c.text.slice(0, 20)),
    );
  }
});

test('phone: Iranian mobile normalisation, masking', () => {
  const v = vec('phone');
  for (const [input, out] of v.normalise) assert.equal(normaliseIranMobile(input), out, String(input));
  for (const [input, out] of v.mask) assert.equal(maskPhone(input), out);
  for (const [input, out] of v.toLocal) assert.equal(toLocalIran(input), out);
  assert.equal(toAsciiDigits('۱۲۳٤٥٦'), '123456');
});

test('offers: discount maths vectors', () => {
  for (const c of vec('offers').cases) {
    const r = computeDiscount(c.offer, c.cart);
    assert.equal(r.ok, c.expect.ok, c.name);
    if (r.ok) assert.deepEqual(r.discount, { shipping: c.expect.shipping, items: c.expect.items, total: c.expect.total }, c.name);
    else assert.equal(r.reason, c.expect.reason, c.name);
  }
  for (const c of vec('offers').invalid) assert.ok(validateOffer(c.offer).length > 0, c.name);
  assert.deepEqual(validateOffer({ kind: 'order_percent', value: 15, maxDiscount: 1000 }), []);
  assert.match(describeOffer({ kind: 'order_percent', value: 15, maxDiscount: 200000, minOrder: 500000 }, 'Toman'), /15% off items, up to 200000 Toman, min order 500000 Toman/);
});

test('discount never negative, never above its base (property check)', () => {
  const kinds = ['shipping_free', 'shipping_percent', 'shipping_fixed', 'order_percent', 'order_fixed'] as const;
  let seed = 12345;
  const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n);
  for (let i = 0; i < 3000; i++) {
    const kind = kinds[rnd(5)] as (typeof kinds)[number];
    const cart = { subtotal: rnd(5_000_000), shipping: rnd(300_000) };
    const r = computeDiscount({ kind, value: 1 + rnd(100), maxDiscount: 1 + rnd(2_000_000) }, cart);
    if (!r.ok) continue;
    assert.ok(r.discount.shipping >= 0 && r.discount.items >= 0);
    assert.ok(r.discount.shipping <= cart.shipping && r.discount.items <= cart.subtotal);
    assert.ok(Number.isInteger(r.discount.total));
  }
});

test('windows: within / overnight / DST vectors', () => {
  for (const c of vec('windows').within) assert.equal(isWithin(new Date(c.now), c.rules), c.expect, c.name);
});

test('windows: nextOpening and quiet-hour send time vectors', () => {
  const v = vec('windows');
  for (const c of v.nextOpening) assert.equal(nextOpening(new Date(c.now), c.rules)?.toISOString() ?? null, c.expect, c.name);
  for (const c of v.quiet) {
    const allowed = allowedFromQuiet(c.quiet.tz, c.quiet.start, c.quiet.end);
    assert.equal(nextAllowedSend(new Date(c.now), allowed).toISOString(), c.expectSendAt, c.name);
  }
  for (const c of v.invalid) assert.ok(validateRules(c.rules).length > 0, c.name);
  assert.equal(describeWindows({ tz: 'Asia/Tehran', windows: [{ days: [1, 2, 3, 4, 5, 6, 7], start: '18:00', end: '22:00' }] }), '18:00-22:00');
});

function toCoupon(c: any): Coupon {
  const t = (x: string | null) => (x ? Date.parse(x) : null);
  return { ...c, validFrom: t(c.validFrom), validUntil: t(c.validUntil), heldUntil: t(c.heldUntil), redeemedAt: null, redeemedOrderId: null, isTest: false, createdAt: 0 };
}

test('coupon: validation order and reasons', () => {
  for (const s of vec('coupon').scenarios) {
    const r = validateCoupon(s.coupon ? toCoupon(s.coupon) : null, { ...s.input, now: Date.parse(s.input.now) });
    assert.equal(r.ok, s.expect.ok, s.name);
    if (r.ok) assert.equal(r.discount.total, s.expect.total, s.name);
    else {
      assert.equal(r.reason, s.expect.reason, s.name);
      if (s.expect.nextOpening) assert.equal(new Date((r.detail as any).nextOpening).toISOString(), s.expect.nextOpening, s.name);
    }
  }
  assert.equal(checkFormat('not a code').ok, false);
});

test('analytics: peak/quiet profile matches the Python reference', () => {
  for (const c of vec('peak').cases) {
    const p = buildProfile(c.timestamps.map((at: number) => ({ at })), { tz: c.tz, ...c.options });
    const e = c.expect;
    assert.equal(p.visits, e.visits, c.name);
    assert.equal(p.distinctDays, e.distinctDays, c.name);
    assert.equal(p.confidence, e.confidence, c.name);
    assert.deepEqual(p.matrix, e.matrix, c.name);
    assert.deepEqual(p.hourly, e.hourly, c.name);
    assert.deepEqual(p.fine, e.fine, c.name);
    const slim = (w: any[]) => w.map((x) => ({ start: x.start, end: x.end, visits: x.visits }));
    assert.deepEqual(slim(p.peakWindows), slim(e.peak), c.name);
    assert.deepEqual(slim(p.quietWindows), slim(e.quiet), c.name);
    p.peakWindows.forEach((w, i) => assert.ok(Math.abs(w.sharePercent - e.peak[i].share) <= 0.1, c.name));
    for (const [k, v] of Object.entries(e.bestPerWeekday) as [string, any][]) {
      const got = p.bestWindowPerWeekday[k];
      assert.equal(got ? `${got.start}-${got.end}:${got.visits}` : null, v ? `${v.start}-${v.end}:${v.visits}` : null, `${c.name} weekday ${k}`);
    }
  }
});

test('template: placeholders, unknowns and opt-out', () => {
  assert.equal(render('Hi {name}, code {code}', { name: 'Sara', code: 'X' }), 'Hi Sara, code X');
  assert.throws(() => render('Hi {nam}', {}));
  assert.deepEqual(unknownPlaceholders('{name} {foo}'), ['foo']);
  assert.equal(ensureOptOut('hello', 'لغو 11'), 'hello لغو 11');
  assert.equal(ensureOptOut('hello لغو 11', 'لغو 11'), 'hello لغو 11');
});

test('experiments: assignment is deterministic, balanced and holdout-aware', () => {
  assert.deepEqual(assign('c1', 'u1', { holdoutPercent: 10 }), assign('c1', 'u1', { holdoutPercent: 10 }));
  let hold = 0;
  const per: Record<string, number> = { A: 0, B: 0 };
  const N = 20000;
  for (let i = 0; i < N; i++) {
    const a = assign('camp-x', `user-${i}`, { holdoutPercent: 10, variants: [{ id: 'A', weight: 1 }, { id: 'B', weight: 1 }] });
    if (a.group === 'holdout') hold++;
    else per[a.variant] = (per[a.variant] ?? 0) + 1;
  }
  assert.ok(Math.abs(hold / N - 0.1) < 0.01, `holdout share ${hold / N}`);
  assert.ok(Math.abs((per.A as number) / (per.B as number) - 1) < 0.05);
  assert.equal(assign('c', 'u', { holdoutPercent: 0 }).group, 'treated');
  assert.ok(bucket10k('a', 'b') >= 0 && bucket10k('a', 'b') < 10000);
});

test('experiments: two-proportion test', () => {
  const big = compareProportions({ n: 5000, converted: 400 }, { n: 500, converted: 25 });
  assert.ok(big.lift > 0.02 && big.significant && big.pValue < 0.05);
  const same = compareProportions({ n: 1000, converted: 50 }, { n: 1000, converted: 50 });
  assert.equal(same.significant, false);
  assert.equal(same.lift, 0);
  const tiny = compareProportions({ n: 20, converted: 3 }, { n: 20, converted: 0 });
  assert.equal(tiny.enough, false);
  assert.equal(tiny.significant, false);
});

test('simulator: costs, subsidy and break-even', () => {
  const r = simulate({ audience: 1000, segments: 2, costPerSegment: 250, avgDiscount: 50_000, avgOrderValue: 600_000, redeemRate: 0.05, incrementalShare: 0.4, margin: 0.3 });
  assert.equal(r.smsCost, 500_000);
  assert.equal(r.redemptions, 50);
  assert.equal(r.discountCost, 2_500_000);
  assert.equal(r.incrementalRevenue, 12_000_000);
  assert.equal(r.subsidisedRevenue, 18_000_000);
  assert.equal(r.netEffect, 12_000_000 * 0.3 - 500_000 - 2_500_000);
  assert.ok(r.breakEvenIncrementalShare !== null && r.breakEvenIncrementalShare > 0.3 && r.breakEvenIncrementalShare < 0.4);
});
