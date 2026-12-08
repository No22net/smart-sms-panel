// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// Campaign builder backend: preview -> draft -> test send -> confirm (queues messages + reserves coupons) -> pause/resume/cancel -> report.
import { analyse } from '../segments';
import { assign, compareProportions, type Variant } from '../stats';
import { validateOffer } from '../offers';
import { normaliseIranMobile } from '../phone';
import { unknownPlaceholders } from '../template';
import type { Offer, WindowRules } from '../types';
import { allowedFromQuiet, isWithin, nextAllowedSend, validateRules } from '../windows';
import { buildCoupon, renderBody, withCodeRetry, type MessageSpec } from './message';
import type { MessageRow, CampaignRow } from '../db/store';
import { getSettings, PromoError, type AudienceFilter, type Ctx, type Customer } from './context';

export interface CampaignConfig extends MessageSpec {
  audience: AudienceFilter;
  /** absolute expiry of every code (epoch ms) */
  validUntil: number;
  /** sender line; defaults to settings.sender */
  sender?: string;
  /** optional A/B: id -> template text. Falls back to `template`. */
  templates?: Record<string, string>;
  variants?: Variant[];
  /** 0-50: share of the audience that is deliberately NOT messaged, to measure real uplift */
  holdoutPercent?: number;
  /** null/undefined = as soon as confirmed */
  sendAt?: number | null;
  /** create one tracked short link for the campaign (needs settings.shortBaseUrl) */
  shortLink?: boolean;
  strategy?: 'fill_valley' | 'ride_peak' | 'win_back' | 'free_shipping_nudge' | 'custom';
  testSentAt?: number | null;
  recipients?: number;
}

export interface Eligible extends Customer {
  e164: string;
}
export interface AudiencePreview {
  candidates: number;
  eligible: Eligible[];
  excluded: Record<'invalid_number' | 'no_consent' | 'opted_out' | 'duplicate_phone', number>;
}

export async function previewAudience(ctx: Ctx, filter: AudienceFilter): Promise<AudiencePreview> {
  const candidates = await ctx.host.findAudience(filter);
  const excluded = { invalid_number: 0, no_consent: 0, opted_out: 0, duplicate_phone: 0 };
  const withPhone: Eligible[] = [];
  const seen = new Set<string>();
  for (const c of candidates) {
    const e164 = normaliseIranMobile(c.phone);
    if (!e164) excluded.invalid_number++;
    else if (seen.has(e164)) excluded.duplicate_phone++;
    else {
      seen.add(e164);
      withPhone.push({ ...c, e164 });
    }
  }
  const status = await ctx.store.consentStatuses(withPhone.map((c) => c.e164));
  const eligible: Eligible[] = [];
  for (const c of withPhone) {
    const st = status.get(c.e164);
    if (st === 'opted_in') eligible.push(c);
    else if (st === 'opted_out') excluded.opted_out++;
    else excluded.no_consent++;
  }
  return { candidates: candidates.length, eligible, excluded };
}

/** Structural checks so malformed API input becomes a 400 with a clear message, never a crash. */
export function shapeErrors(c: Record<string, unknown>): string[] {
  const e: string[] = [];
  const obj = (v: unknown) => v !== null && typeof v === 'object' && !Array.isArray(v);
  if (!obj(c)) return ['config must be an object'];
  if (!obj(c.offer)) e.push('offer is required');
  if (!obj(c.schedule) || !Array.isArray((c.schedule as Record<string, unknown>).windows) || typeof (c.schedule as Record<string, unknown>).tz !== 'string') e.push('schedule { tz, windows[] } is required');
  if (typeof c.template !== 'string' || !c.template) e.push('template is required');
  if (!Number.isFinite(c.validUntil)) e.push('validUntil (epoch ms) is required');
  if ('audience' in c && !obj(c.audience)) e.push('audience must be an object');
  if (!obj(c.audience)) e.push('audience is required');
  return e;
}

export function validateConfig(cfg: CampaignConfig, now: number, quiet?: WindowRules, enabled?: Set<string>): string[] {
  const errs: string[] = shapeErrors(cfg as unknown as Record<string, unknown>);
  if (errs.length) return errs; // malformed input: report it, never throw
  if (enabled && !enabled.has('experiments') && (cfg.holdoutPercent || cfg.variants || cfg.templates)) errs.push('experiments module is not enabled (holdout / A-B)');
  if (enabled && !enabled.has('shortlinks') && cfg.shortLink) errs.push('shortlinks module is not enabled');
  errs.push(...validateOffer(cfg.offer));
  errs.push(...validateRules(cfg.schedule));
  const templates = [cfg.template, ...Object.values(cfg.templates ?? {})];
  for (const t of templates) {
    const u = unknownPlaceholders(t);
    if (u.length) errs.push(`unknown placeholder(s): ${u.join(', ')}`);
    if (!t.includes('{code}')) errs.push('template must contain {code}');
  }
  if (cfg.validUntil <= now) errs.push('validUntil must be in the future');
  if (cfg.holdoutPercent !== undefined && (cfg.holdoutPercent < 0 || cfg.holdoutPercent > 50)) errs.push('holdoutPercent must be 0-50');
  if (cfg.sendAt && quiet && !isWithin(cfg.sendAt, quiet)) errs.push('sendAt falls inside quiet hours');
  return errs;
}

export async function createDraft(ctx: Ctx, input: { name: string; config: CampaignConfig; actor: string }): Promise<CampaignRow> {
  const s = await getSettings(ctx);
  const errs = validateConfig(input.config, ctx.now(), allowedFromQuiet(s.tz, s.quietStart, s.quietEnd), ctx.enabled);
  if (errs.length) throw new PromoError('invalid_campaign', errs.join('; '), { errors: errs });
  const id = ctx.id();
  await ctx.store.insertCampaign({ id, kind: 'campaign', name: input.name, status: 'draft', config: { ...input.config, testSentAt: null }, createdBy: input.actor, createdAt: ctx.now() });
  await ctx.store.audit(ctx.id(), ctx.now(), input.actor, 'campaign.created', id, { name: input.name });
  return (await ctx.store.getCampaign(id)) as CampaignRow;
}

async function mustGet(ctx: Ctx, id: string): Promise<CampaignRow> {
  const c = await ctx.store.getCampaign(id);
  if (!c) throw new PromoError('not_found', 'campaign not found');
  return c;
}

/** Mandatory safety gate 1: a real (flagged) code goes to the owner's own number only. */
export async function testSend(ctx: Ctx, p: { campaignId: string; ownerPhone: string; actor: string }): Promise<{ body: string; segments: number }> {
  const c = await mustGet(ctx, p.campaignId);
  if (c.status !== 'draft') throw new PromoError('bad_state', 'test send is only for drafts');
  const to = normaliseIranMobile(p.ownerPhone);
  if (!to) throw new PromoError('invalid_phone', 'owner phone is not a valid Iranian mobile number');
  const s = await getSettings(ctx);
  const cfg = c.config as CampaignConfig;
  const now = ctx.now();
  const { coupon, display } = buildCoupon({ id: ctx.id(), customerId: `test:${p.actor}`, campaignId: c.id, spec: cfg, validUntil: cfg.validUntil, now, settings: s, ...(ctx.random ? { random: ctx.random } : {}), isTest: true, reserved: false });
  const { body, segments } = renderBody({ spec: cfg, name: 'Test', display, validUntil: cfg.validUntil, settings: s });
  await withCodeRetry(() => ctx.store.insertCoupon(coupon));
  await ctx.provider.send(to, body, { clientRef: `test-${coupon.id}`, ...(cfg.sender ?? s.sender ? { sender: (cfg.sender ?? s.sender) as string } : {}) });
  await ctx.store.updateCampaignConfig(c.id, { ...cfg, testSentAt: now });
  await ctx.store.audit(ctx.id(), now, p.actor, 'campaign.test_sent', c.id, null);
  return { body, segments };
}

export interface ConfirmSummary {
  recipients: number;
  holdout: number;
  excluded: AudiencePreview['excluded'];
  estimatedCost: number;
  segmentsPerMessage: number;
  overlapRecipients: number;
  sendAt: number;
}

export async function confirmCampaign(ctx: Ctx, p: { campaignId: string; actor: string; confirmRecipients?: number }): Promise<ConfirmSummary> {
  const c = await mustGet(ctx, p.campaignId);
  if (c.status !== 'draft') throw new PromoError('bad_state', `campaign is ${c.status}`);
  const cfg = c.config as CampaignConfig;
  const s = await getSettings(ctx);
  const now = ctx.now();
  const quiet = allowedFromQuiet(s.tz, s.quietStart, s.quietEnd);
  const errs = validateConfig(cfg, now, quiet, ctx.enabled);
  if (errs.length) throw new PromoError('invalid_campaign', errs.join('; '), { errors: errs });
  if (!cfg.testSentAt) throw new PromoError('test_send_required', 'send a test to your own number first');
  const sendAt = cfg.sendAt ?? now;
  if (!isWithin(sendAt, quiet)) throw new PromoError('quiet_hours', 'cannot send during quiet hours', { nextAllowed: nextAllowedSend(sendAt, quiet).getTime() });

  const prev = await previewAudience(ctx, cfg.audience);
  if (prev.eligible.length === 0) throw new PromoError('empty_audience', 'no eligible recipients (check consent)');
  if (prev.eligible.length > s.confirmThreshold && p.confirmRecipients !== prev.eligible.length) {
    throw new PromoError('confirmation_required', `type the recipient count (${prev.eligible.length}) to confirm`, { recipients: prev.eligible.length });
  }
  const dayStart = now - (now % 86_400_000);
  const already = await ctx.store.sentToday(dayStart);
  if (already + prev.eligible.length > s.dailyCap) throw new PromoError('daily_cap', `daily cap ${s.dailyCap} would be exceeded`, { already, adding: prev.eligible.length });

  const overlap = await ctx.store.recentCampaignsFor(prev.eligible.map((e) => e.id), now - 86_400_000, c.id);
  const link = cfg.shortLink ? await ensureShortLink(ctx, s, c.id, cfg.link ?? s.shopUrl) : undefined;

  let holdout = 0;
  let segs = 0;
  for (let i = 0; i < prev.eligible.length; i += 100) {
    const slice = prev.eligible.slice(i, i + 100);
    await withCodeRetry(() =>
      ctx.store.tx(async (st) => {
        for (const cust of slice) {
          const a = assign(c.id, cust.id, { holdoutPercent: cfg.holdoutPercent ?? 0, ...(cfg.variants ? { variants: cfg.variants } : {}) });
          const msgBase: Omit<MessageRow, 'body' | 'status' | 'variant' | 'segments' | 'couponId'> = {
            id: ctx.id(), campaignId: c.id, customerId: cust.id, dedupeKey: 'once', phone: cust.e164, errorClass: null, errorDetail: null,
            providerMessageId: null, attempts: 0, queuedAt: now, nextAttemptAt: null, sentAt: null, deliveredAt: null,
          };
          if (a.group === 'holdout') {
            await st.insertMessageWithCoupon({ ...msgBase, body: '', status: 'holdout', variant: 'holdout', segments: 0, couponId: null }, null);
            holdout++;
            continue;
          }
          const spec: MessageSpec = { ...cfg, template: cfg.templates?.[a.variant] ?? cfg.template };
          const { coupon, display } = buildCoupon({ id: ctx.id(), customerId: cust.id, campaignId: c.id, spec, validUntil: cfg.validUntil, now, settings: s, ...(ctx.random ? { random: ctx.random } : {}) });
          const { body, segments } = renderBody({ spec, name: cust.name, display, validUntil: cfg.validUntil, settings: s, ...(link ? { shortLink: link } : {}) });
          segs = Math.max(segs, segments);
          await st.insertMessageWithCoupon({ ...msgBase, body, status: 'queued', variant: a.variant, segments, couponId: coupon.id, nextAttemptAt: sendAt > now ? sendAt : null }, coupon);
        }
      }),
    );
  }
  const recipients = prev.eligible.length - holdout;
  await ctx.store.updateCampaignConfig(c.id, { ...cfg, recipients });
  await ctx.store.transitionCampaign(c.id, ['draft'], 'sending', { now });
  await ctx.store.audit(ctx.id(), now, p.actor, 'campaign.confirmed', c.id, { recipients, holdout });
  return { recipients, holdout, excluded: prev.excluded, estimatedCost: Math.round(recipients * segs * s.costPerSegment * 100) / 100, segmentsPerMessage: segs, overlapRecipients: overlap, sendAt };
}

async function ensureShortLink(ctx: Ctx, s: Awaited<ReturnType<typeof getSettings>>, campaignId: string, target: string): Promise<string> {
  if (!s.shortBaseUrl) throw new PromoError('short_link_unconfigured', 'set settings.shortBaseUrl to use short links');
  const code = Array.from((globalThis.crypto as Crypto).getRandomValues(new Uint8Array(6)), (b) => 'abcdefghijkmnpqrstuvwxyz23456789'[b & 31]).join('');
  await ctx.store.createShortLink(code, target, campaignId, ctx.now());
  return `${s.shortBaseUrl.replace(/\/$/, '')}/${code}`;
}

export async function pauseCampaign(ctx: Ctx, id: string, actor: string, reason = 'paused by owner'): Promise<boolean> {
  const ok = await ctx.store.transitionCampaign(id, ['sending'], 'paused', { reason, now: ctx.now() });
  if (ok) await ctx.store.audit(ctx.id(), ctx.now(), actor, 'campaign.paused', id, { reason });
  return ok;
}
export async function resumeCampaign(ctx: Ctx, id: string, actor: string): Promise<boolean> {
  const ok = await ctx.store.transitionCampaign(id, ['paused'], 'sending', { now: ctx.now() });
  if (ok) await ctx.store.audit(ctx.id(), ctx.now(), actor, 'campaign.resumed', id, null);
  return ok;
}
/** Cancel: unsent messages are skipped and their coupons voided. Already-sent codes keep working. */
export async function cancelCampaign(ctx: Ctx, id: string, actor: string): Promise<{ skipped: number; voided: number }> {
  const c = await mustGet(ctx, id);
  if (!['draft', 'sending', 'paused'].includes(c.status)) throw new PromoError('bad_state', `campaign is ${c.status}`);
  await ctx.store.transitionCampaign(id, ['draft', 'sending', 'paused'], 'cancelled', { now: ctx.now() });
  const skipped = await ctx.store.skipQueuedOfCampaign(id, 'campaign cancelled');
  const voided = await ctx.store.voidUnsentCouponsOfCampaign(id);
  await ctx.store.audit(ctx.id(), ctx.now(), actor, 'campaign.cancelled', id, { skipped, voided });
  return { skipped, voided };
}

export interface Report {
  status: string;
  messages: Record<string, number>;
  recipients: number;
  sent: number;
  delivered: number;
  failed: number;
  skipped: number;
  deliveryRate: number | null;
  codesRedeemed: number;
  redemptionRate: number | null;
  discountGiven: number;
  revenueFromCodes: number;
  smsCost: number;
  roi: number | null;
  clicks: number;
  uplift: null | { treated: { n: number; converted: number }; control: { n: number; converted: number }; liftPoints: number; ci95: [number, number]; significant: boolean; enough: boolean; note: string };
  variants: Array<{ variant: string; n: number; redeemed: number; rate: number }>;
}

export async function campaignReport(ctx: Ctx, id: string): Promise<Report> {
  const c = await mustGet(ctx, id);
  const s = await getSettings(ctx);
  const m = await ctx.store.messageCounts(id);
  const sent = (m.sent ?? 0) + (m.delivered ?? 0) + (m.unknown ?? 0);
  const rt = await ctx.store.redemptionTotals(id);
  const segRows = await ctx.store.listMessages(id, 100000);
  const segTotal = segRows.filter((r) => ['sent', 'delivered', 'unknown'].includes(r.status)).reduce((a, r) => a + (r.segments ?? 0), 0);
  const smsCost = Math.round(segTotal * s.costPerSegment * 100) / 100;
  const net = rt.orderTotal - rt.discount - smsCost;
  let uplift: Report['uplift'] = null;
  const redeemedBy = await ctx.store.redeemedByCustomer(id);
  const holdoutRows = await ctx.store.customersOfCampaign(id, ['holdout']);
  if (holdoutRows.length > 0 && c.confirmedAt && ctx.host.ordersBetween) {
    const orders = await ctx.host.ordersBetween(c.confirmedAt, Math.min(ctx.now(), (c.config as CampaignConfig).validUntil));
    const bought = new Set(orders.map((o) => o.customerId));
    const treatedRows = await ctx.store.customersOfCampaign(id, ['sent', 'delivered', 'unknown', 'failed', 'queued', 'sending']);
    const treated = { n: treatedRows.length, converted: treatedRows.filter((r) => bought.has(r.customerId)).length };
    const control = { n: holdoutRows.length, converted: holdoutRows.filter((r) => bought.has(r.customerId)).length };
    const cmp = compareProportions(treated, control);
    uplift = { treated, control, liftPoints: Math.round(cmp.lift * 10000) / 100, ci95: [Math.round(cmp.ci95[0] * 10000) / 100, Math.round(cmp.ci95[1] * 10000) / 100], significant: cmp.significant, enough: cmp.enough, note: cmp.enough ? 'percentage points of extra buyers vs the holdout group' : 'too few orders for a reliable conclusion yet' };
  }
  const byVariant = new Map<string, { n: number; redeemed: number }>();
  for (const r of segRows) {
    if (r.status === 'holdout' || !r.variant) continue;
    const v = byVariant.get(r.variant) ?? { n: 0, redeemed: 0 };
    v.n++;
    if (redeemedBy.has(r.customerId)) v.redeemed++;
    byVariant.set(r.variant, v);
  }
  const recipients = (c.config as CampaignConfig).recipients ?? sent;
  return {
    status: c.status, messages: m, recipients, sent, delivered: m.delivered ?? 0, failed: m.failed ?? 0, skipped: m.skipped ?? 0,
    deliveryRate: sent ? Math.round(((m.delivered ?? 0) / sent) * 1000) / 10 : null,
    codesRedeemed: rt.redeemed, redemptionRate: sent ? Math.round((rt.redeemed / sent) * 1000) / 10 : null,
    discountGiven: rt.discount, revenueFromCodes: rt.orderTotal, smsCost, roi: smsCost + rt.discount > 0 ? Math.round((net / (smsCost + rt.discount)) * 100) / 100 : null,
    clicks: await ctx.store.shortLinkClicks(id), uplift,
    variants: [...byVariant.entries()].map(([variant, v]) => ({ variant, n: v.n, redeemed: v.redeemed, rate: v.n ? Math.round((v.redeemed / v.n) * 1000) / 10 : 0 })),
  };
}

export { analyse };
export type { Offer };
