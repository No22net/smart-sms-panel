// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// Shared types. Money is ALWAYS an integer in the smallest unit the shop uses (never floats).

export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7; // ISO: Mon=1 ... Sun=7

/** "HH:MM" wall-clock; `end` is exclusive and may be "24:00". start > end means an overnight window. */
export interface TimeWindow {
  days: Weekday[];
  start: string;
  end: string;
}

/** Empty `windows` = usable at any time. `tz` is an IANA zone such as "Asia/Tehran". */
export interface WindowRules {
  tz: string;
  windows: TimeWindow[];
}

export type OfferKind =
  | 'shipping_free'
  | 'shipping_percent'
  | 'shipping_fixed'
  | 'order_percent'
  | 'order_fixed';

export interface Offer {
  kind: OfferKind;
  /** percent (1-100) for *_percent, amount for *_fixed */
  value?: number;
  /** mandatory for *_percent kinds */
  maxDiscount?: number;
  minOrder?: number;
  firstOrderOnly?: boolean;
  stackable?: boolean;
}

export interface CouponRules {
  offer: Offer;
  schedule: WindowRules;
}

export type CouponStatus = 'reserved' | 'issued' | 'held' | 'redeemed' | 'expired' | 'void';

export interface Coupon {
  id: string;
  code: string; // normalised, no hyphens
  customerId: string;
  campaignId: string | null;
  rules: CouponRules; // frozen snapshot at creation time
  validFrom: number | null; // epoch ms (UTC)
  validUntil: number | null;
  status: CouponStatus;
  heldUntil: number | null;
  heldOrderId: string | null;
  redeemedAt: number | null;
  redeemedOrderId: string | null;
  isTest: boolean;
  createdAt: number;
}

export interface Cart {
  subtotal: number; // items total before any discount
  shipping: number;
  isFirstOrder?: boolean;
  hasOtherCoupon?: boolean;
}

export type RejectReason =
  | 'invalid_format'
  | 'not_found'
  | 'already_used'
  | 'expired'
  | 'not_yours'
  | 'not_started'
  | 'outside_hours'
  | 'on_hold'
  | 'min_order'
  | 'first_order_only'
  | 'not_stackable'
  | 'nothing_to_discount';

export interface Discount {
  shipping: number;
  items: number;
  total: number;
}

export type Result<T, E = RejectReason> = ({ ok: true } & T) | { ok: false; reason: E; detail?: Record<string, unknown> };
