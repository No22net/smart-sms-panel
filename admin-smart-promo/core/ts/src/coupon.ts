// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// Pure validation in the order defined by references/coupon-engine.md section 4 (cheapest first, stop at first failure).
import { normalise, verify } from './codes';
import { computeDiscount } from './offers';
import type { Cart, Coupon, Discount, RejectReason, Result } from './types';
import { isWithin, nextOpening } from './windows';

export const HOLD_MINUTES = 15;

export interface ValidateInput {
  now: number; // epoch ms
  customerId: string | null; // null = not logged in
  orderId: string;
  cart: Cart;
}

/** Step 1 (before any database lookup). */
export function checkFormat(code: string, prefix = ''): Result<{ raw: string }> {
  if (!verify(code, prefix)) return { ok: false, reason: 'invalid_format' };
  return { ok: true, raw: normalise(code, prefix) };
}

export function validateCoupon(coupon: Coupon | null, input: ValidateInput): Result<{ discount: Discount; nextHold: boolean }> {
  const { now } = input;
  if (!coupon) return { ok: false, reason: 'not_found' };

  switch (coupon.status) {
    case 'reserved':
      return { ok: false, reason: 'not_found' }; // created but never sent
    case 'redeemed':
      return { ok: false, reason: 'already_used' };
    case 'void':
    case 'expired':
      return { ok: false, reason: 'expired' };
    case 'held': {
      const stillHeld = (coupon.heldUntil ?? 0) > now;
      if (stillHeld && coupon.heldOrderId !== input.orderId) return { ok: false, reason: 'on_hold' };
      break; // same order re-applying (idempotent) or the hold already lapsed
    }
    case 'issued':
      break;
  }

  // ownership: never reveal that a code exists for someone else
  if (input.customerId === null) return { ok: false, reason: 'not_found' };
  if (input.customerId !== coupon.customerId) return { ok: false, reason: 'not_yours' };

  if (coupon.validFrom !== null && coupon.validFrom > now) return { ok: false, reason: 'not_started' };
  if (coupon.validUntil !== null && coupon.validUntil <= now) return { ok: false, reason: 'expired' };

  // time window is evaluated at HOLD time only; redeem never re-checks it
  if (!isWithin(now, coupon.rules.schedule)) {
    const next = nextOpening(now, coupon.rules.schedule);
    return { ok: false, reason: 'outside_hours', detail: { nextOpening: next ? next.getTime() : null, tz: coupon.rules.schedule.tz } };
  }

  const d = computeDiscount(coupon.rules.offer, input.cart);
  if (!d.ok) return d as { ok: false; reason: RejectReason; detail?: Record<string, unknown> };
  return { ok: true, discount: d.discount, nextHold: true };
}
