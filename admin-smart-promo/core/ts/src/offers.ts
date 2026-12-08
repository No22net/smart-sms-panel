// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// Discount maths: integers only, round DOWN, never negative, never above the base it applies to.
import type { Cart, Discount, Offer, RejectReason, Result } from './types';

const PERCENT_KINDS = new Set(['shipping_percent', 'order_percent']);
const FIXED_KINDS = new Set(['shipping_fixed', 'order_fixed']);

export function validateOffer(o: Offer): string[] {
  const errs: string[] = [];
  const isInt = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n);
  if (!['shipping_free', 'shipping_percent', 'shipping_fixed', 'order_percent', 'order_fixed'].includes(o.kind)) errs.push(`unknown kind "${o.kind}"`);
  if (PERCENT_KINDS.has(o.kind)) {
    if (!isInt(o.value) || o.value < 1 || o.value > 100) errs.push('value must be an integer percent 1-100');
    if (!isInt(o.maxDiscount) || o.maxDiscount < 1) errs.push('maxDiscount (cap) is mandatory for percent offers');
  }
  if (FIXED_KINDS.has(o.kind) && (!isInt(o.value) || o.value < 1)) errs.push('value must be a positive integer amount');
  if (o.minOrder !== undefined && (!isInt(o.minOrder) || o.minOrder < 0)) errs.push('minOrder must be a non-negative integer');
  return errs;
}

export function computeDiscount(offer: Offer, cart: Cart): Result<{ discount: Discount }> {
  const subtotal = Math.max(0, Math.floor(cart.subtotal));
  const shipping = Math.max(0, Math.floor(cart.shipping));
  // min order is evaluated on the subtotal BEFORE the discount
  if (offer.minOrder !== undefined && subtotal < offer.minOrder) {
    return { ok: false, reason: 'min_order', detail: { missing: offer.minOrder - subtotal } };
  }
  if (offer.firstOrderOnly && cart.isFirstOrder === false) return { ok: false, reason: 'first_order_only' };
  if (cart.hasOtherCoupon && !offer.stackable) return { ok: false, reason: 'not_stackable' };

  const pct = (base: number) => Math.floor((base * (offer.value ?? 0)) / 100);
  const cap = (n: number) => (offer.maxDiscount === undefined ? n : Math.min(n, offer.maxDiscount));
  let s = 0;
  let i = 0;
  switch (offer.kind) {
    case 'shipping_free':
      s = shipping;
      break;
    case 'shipping_percent':
      s = Math.min(cap(pct(shipping)), shipping);
      break;
    case 'shipping_fixed':
      s = Math.min(offer.value ?? 0, shipping);
      break;
    case 'order_percent':
      i = Math.min(cap(pct(subtotal)), subtotal);
      break;
    case 'order_fixed':
      i = Math.min(offer.value ?? 0, subtotal);
      break;
    default:
      return { ok: false, reason: 'nothing_to_discount' as RejectReason };
  }
  s = Math.max(0, s);
  i = Math.max(0, i);
  if (s + i <= 0) return { ok: false, reason: 'nothing_to_discount' };
  return { ok: true, discount: { shipping: s, items: i, total: s + i } };
}

/** Plain-language summary for the owner/shopper, e.g. "15% off items, up to 200000, min order 500000". */
export function describeOffer(o: Offer, unit = ''): string {
  const u = unit ? ` ${unit}` : '';
  const min = o.minOrder ? `, min order ${o.minOrder}${u}` : '';
  const first = o.firstOrderOnly ? ', first order only' : '';
  switch (o.kind) {
    case 'shipping_free': return `Free shipping${min}${first}`;
    case 'shipping_percent': return `${o.value}% off shipping, up to ${o.maxDiscount}${u}${min}${first}`;
    case 'shipping_fixed': return `${o.value}${u} off shipping${min}${first}`;
    case 'order_percent': return `${o.value}% off items, up to ${o.maxDiscount}${u}${min}${first}`;
    case 'order_fixed': return `${o.value}${u} off items${min}${first}`;
  }
}
