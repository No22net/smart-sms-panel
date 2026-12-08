// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// Checkout-facing coupon operations: apply (hold) -> confirm payment (redeem) -> release / cancel. Server-side only.
import { checkFormat, validateCoupon } from '../coupon';
import type { Cart, Discount, RejectReason } from '../types';
import { getSettings, type Ctx } from './context';
import { rateLimit } from './guard';

export type ApplyResult =
  | { ok: true; couponId: string; discount: Discount; holdUntil: number }
  | { ok: false; reason: RejectReason | 'rate_limited'; detail?: Record<string, unknown> };

export async function applyCoupon(
  ctx: Ctx,
  input: { code: string; customerId: string | null; orderId: string; cart: Cart; sessionKey?: string },
): Promise<ApplyResult> {
  const s = await getSettings(ctx);
  const now = ctx.now();
  const fail = async (reason: RejectReason | 'rate_limited', detail?: Record<string, unknown>): Promise<ApplyResult> => {
    await ctx.store.logAttempt(ctx.id(), now, input.code, input.customerId, 'fail', reason);
    return detail ? { ok: false, reason, detail } : { ok: false, reason };
  };

  const keys = [input.sessionKey ? `apply:s:${input.sessionKey}` : null, input.customerId ? `apply:c:${input.customerId}` : null].filter(Boolean) as string[];
  for (const k of ctx.enabled.has('guard') ? keys : []) {
    const rl = await rateLimit(ctx, k, { perMinute: s.applyPerMinute, perDay: s.applyPerDay });
    if (!rl.allowed) return fail('rate_limited', { retryAfterSeconds: rl.retryAfterSeconds });
  }

  const f = checkFormat(input.code, s.codePrefix);
  if (!f.ok) return fail('invalid_format');
  const coupon = await ctx.store.getCouponByCode(f.raw);
  const v = validateCoupon(coupon, { now, customerId: input.customerId, orderId: input.orderId, cart: input.cart });
  if (!v.ok) return fail(v.reason, v.detail);
  if (!coupon) return fail('not_found');

  const holdUntil = now + s.holdMinutes * 60_000;
  const held = await ctx.store.holdCoupon({ id: coupon.id, customerId: coupon.customerId, orderId: input.orderId, now, holdUntil });
  if (!held) return fail('already_used'); // lost a race: someone else got it first
  await ctx.store.logAttempt(ctx.id(), now, input.code, input.customerId, 'ok', null);
  return { ok: true, couponId: coupon.id, discount: v.discount, holdUntil };
}

/** Payment succeeded. `discount`/`orderTotal` are stored for the campaign report. */
export async function confirmPayment(ctx: Ctx, p: { code: string; orderId: string; discountTotal?: number; orderTotal?: number }): Promise<boolean> {
  const s = await getSettings(ctx);
  const f = checkFormat(p.code, s.codePrefix);
  if (!f.ok) return false;
  const c = await ctx.store.getCouponByCode(f.raw);
  if (!c) return false;
  const now = ctx.now();
  const ok = await ctx.store.redeemCoupon({ id: c.id, orderId: p.orderId, now, ...(p.discountTotal !== undefined ? { discountTotal: p.discountTotal } : {}), ...(p.orderTotal !== undefined ? { orderTotal: p.orderTotal } : {}) });
  if (ok) await ctx.store.audit(ctx.id(), now, null, 'coupon.redeemed', c.id, { orderId: p.orderId, discount: p.discountTotal ?? null });
  return ok;
}

/** Payment failed / cart abandoned: give the code back immediately (the nightly job also does this after the hold lapses). */
export async function releaseOrder(ctx: Ctx, orderId: string): Promise<number> {
  return ctx.store.releaseOrder(orderId, ctx.now());
}

/** Owner policy (default): restore a cancelled order's code only while it is still within valid_until. */
export async function cancelOrder(ctx: Ctx, orderId: string): Promise<{ released: number; restored: number }> {
  const now = ctx.now();
  const released = await ctx.store.releaseOrder(orderId, now);
  const restored = await ctx.store.restoreRedeemed(orderId, now);
  if (released + restored) await ctx.store.audit(ctx.id(), now, null, 'coupon.restored', orderId, { released, restored });
  return { released, restored };
}
