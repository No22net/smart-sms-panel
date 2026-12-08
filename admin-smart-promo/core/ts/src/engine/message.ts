// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// Builds the coupon + SMS body for one customer. Shared by campaigns, test sends and automations.
import { format, generateRaw, type RandomBytes } from '../codes';
import { CodeCollision } from '../db/store';
import { describeOffer } from '../offers';
import { analyse } from '../segments';
import { ensureOptOut, render } from '../template';
import type { Coupon, Offer, WindowRules } from '../types';
import { describeWindows } from '../windows';
import type { Settings } from './context';

export interface MessageSpec {
  offer: Offer;
  schedule: WindowRules;
  template: string;
  link?: string;
  linkWithCoupon?: boolean;
}

export function formatExpiry(s: Settings, ms: number): string {
  try {
    return new Intl.DateTimeFormat(s.locale, { timeZone: s.tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString();
  }
}

export function buildCoupon(p: { id: string; customerId: string; campaignId: string | null; spec: MessageSpec; validUntil: number; now: number; settings: Settings; random?: RandomBytes; isTest?: boolean; reserved?: boolean }): { coupon: Coupon; display: string } {
  const raw = generateRaw(p.settings.codeLength, p.random);
  return {
    display: format(raw, p.settings.codePrefix),
    coupon: {
      id: p.id,
      code: raw,
      customerId: p.customerId,
      campaignId: p.campaignId,
      rules: { offer: p.spec.offer, schedule: p.spec.schedule },
      validFrom: null,
      validUntil: p.validUntil,
      status: p.reserved === false ? 'issued' : 'reserved',
      heldUntil: null,
      heldOrderId: null,
      redeemedAt: null,
      redeemedOrderId: null,
      isTest: p.isTest ?? false,
      createdAt: p.now,
    },
  };
}

export function renderBody(p: { spec: MessageSpec; name: string; display: string; validUntil: number; settings: Settings; shortLink?: string }): { body: string; segments: number } {
  const s = p.settings;
  const base = p.shortLink ?? p.spec.link ?? s.shopUrl;
  const link = p.spec.linkWithCoupon && !p.shortLink ? `${base}${base.includes('?') ? '&' : '?'}coupon=${encodeURIComponent(p.display)}` : base;
  const text = render(p.spec.template, {
    name: p.name,
    code: p.display,
    offer: describeOffer(p.spec.offer, s.currency),
    window: describeWindows(p.spec.schedule),
    expiry: formatExpiry(s, p.validUntil),
    link,
    shop: s.shopName,
    optout: s.optOutText,
  });
  const body = ensureOptOut(text, s.optOutText);
  return { body, segments: analyse(body).segments };
}

/** Retries the whole write when a generated code collides with an existing one (practically never: 40 bits). */
export async function withCodeRetry<T>(fn: () => Promise<T>, attempts = 5): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      if (!(e instanceof CodeCollision)) throw e;
      last = e;
    }
  }
  throw last;
}
