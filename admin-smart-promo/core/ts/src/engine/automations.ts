// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// Automations are DATA (a rule row), not code: trigger + delay + offer + window + template. One engine runs them all.
import { normaliseIranMobile } from '../phone';
import { validateOffer } from '../offers';
import type { AutomationRow } from '../db/store';
import { unknownPlaceholders } from '../template';
import type { Offer, WindowRules } from '../types';
import { allowedFromQuiet, isWithin, localParts, nextAllowedSend, validateRules } from '../windows';
import { getSettings, PromoError, type Ctx } from './context';
import type { PromoEvent } from './events';
import { buildCoupon, renderBody, withCodeRetry } from './message';

export type Trigger = 'cart.abandoned' | 'order.paid' | 'customer.birthday' | 'customer.inactive';

export interface AutomationConfig {
  trigger: Trigger;
  delayMinutes: number;
  offer: Offer;
  schedule: WindowRules;
  /** how long the code lives after it is issued */
  validDays: number;
  template: string;
  /** do not message the same customer again within this many days */
  cooldownDays: number;
  /** for customer.inactive */
  inactiveDays?: number;
  sender?: string;
  link?: string;
}

const ANY: WindowRules = { tz: 'Asia/Tehran', windows: [] };

/** Ready-made rules. Insert with saveAutomation(); the owner edits them in the admin panel. */
export const PRESETS: Record<string, { name: string; config: AutomationConfig }> = {
  abandoned_cart: { name: 'Abandoned cart', config: { trigger: 'cart.abandoned', delayMinutes: 60, offer: { kind: 'shipping_free' }, schedule: ANY, validDays: 2, cooldownDays: 14, template: '{name} عزیز، سبد خرید شما در {shop} منتظر است. {offer} با کد {code} تا {expiry}. {link} {optout}' } },
  birthday: { name: 'Birthday', config: { trigger: 'customer.birthday', delayMinutes: 0, offer: { kind: 'order_percent', value: 10, maxDiscount: 200000 }, schedule: ANY, validDays: 7, cooldownDays: 300, template: '{name} عزیز، تولدت مبارک! {offer} با کد {code} تا {expiry}. {link} {optout}' } },
  win_back: { name: 'Win-back', config: { trigger: 'customer.inactive', delayMinutes: 0, inactiveDays: 60, offer: { kind: 'order_percent', value: 10, maxDiscount: 150000 }, schedule: ANY, validDays: 5, cooldownDays: 45, template: '{name} عزیز، دلمون برات تنگ شده! {offer} با کد {code} تا {expiry}. {link} {optout}' } },
  post_purchase: { name: 'Thank-you after purchase', config: { trigger: 'order.paid', delayMinutes: 7 * 1440, offer: { kind: 'shipping_free' }, schedule: ANY, validDays: 14, cooldownDays: 30, template: '{name} عزیز، ممنون از خرید شما از {shop}. برای خرید بعدی: {offer} با کد {code} تا {expiry}. {link} {optout}' } },
};

export function validateAutomation(c: AutomationConfig): string[] {
  if (!c || typeof c !== 'object' || !c.offer || !c.schedule || !Array.isArray(c.schedule.windows) || typeof c.template !== 'string') return ['rule needs offer, schedule { tz, windows[] } and template'];
  const errs = [...validateOffer(c.offer), ...validateRules(c.schedule)];
  const u = unknownPlaceholders(c.template);
  if (u.length) errs.push(`unknown placeholder(s): ${u.join(', ')}`);
  if (!c.template.includes('{code}')) errs.push('template must contain {code}');
  if (!(c.validDays >= 1)) errs.push('validDays must be >= 1');
  if (c.delayMinutes < 0) errs.push('delayMinutes must be >= 0');
  if (c.trigger === 'customer.inactive' && !(c.inactiveDays && c.inactiveDays > 0)) errs.push('inactiveDays is required for customer.inactive');
  return errs;
}

export async function saveAutomation(ctx: Ctx, a: { id?: string; name: string; config: AutomationConfig; enabled?: boolean }, actor: string): Promise<string> {
  const errs = validateAutomation(a.config);
  if (errs.length) throw new PromoError('invalid_automation', errs.join('; '), { errors: errs });
  const id = a.id ?? ctx.id();
  await ctx.store.upsertAutomation({ id, name: a.name, triggerType: a.config.trigger, enabled: a.enabled ?? true, config: a.config as unknown as Record<string, unknown> }, ctx.now());
  await ctx.store.audit(ctx.id(), ctx.now(), actor, 'automation.saved', id, { trigger: a.config.trigger });
  return id;
}

const cfgOf = (r: AutomationRow) => r.config as unknown as AutomationConfig;

/** Event handler (registered on the bus by createPromo). */
export async function handleEvent(ctx: Ctx, e: PromoEvent): Promise<void> {
  const rules = await ctx.store.listAutomations(true);
  const now = e.at ?? ctx.now();
  if (e.type === 'cart.changed') {
    for (const r of rules.filter((x) => cfgOf(x).trigger === 'cart.abandoned')) {
      // a fresh change to the same cart pushes nothing: the dedupe key (cart id) keeps one pending run per cart
      await ctx.store.schedule(ctx.id(), r.id, e.customerId, e.cartId, now + cfgOf(r).delayMinutes * 60_000, null, ctx.now());
    }
  } else if (e.type === 'order.paid' && e.customerId) {
    await ctx.store.cancelPending(e.customerId, rules.filter((x) => cfgOf(x).trigger === 'cart.abandoned').map((x) => x.id)); // they bought: no reminder
    for (const r of rules.filter((x) => cfgOf(x).trigger === 'order.paid')) {
      await ctx.store.schedule(ctx.id(), r.id, e.customerId, e.orderId, now + cfgOf(r).delayMinutes * 60_000, null, ctx.now());
    }
  }
}

async function discover(ctx: Ctx, rules: AutomationRow[]): Promise<number> {
  const s = await getSettings(ctx);
  const p = localParts(ctx.now(), s.tz);
  const today = `${p.year}-${p.month}-${p.day}`;
  const last = await ctx.store.getMeta('automations.discover');
  if (last === today) return 0;
  if (!(await ctx.store.casMeta('automations.discover', last, today))) return 0;
  let n = 0;
  for (const r of rules) {
    const c = cfgOf(r);
    if (c.trigger === 'customer.birthday' && ctx.host.customersWithBirthday) {
      for (const cu of await ctx.host.customersWithBirthday(p.month, p.day)) if (await ctx.store.schedule(ctx.id(), r.id, cu.id, `${p.year}`, ctx.now() + c.delayMinutes * 60_000, null, ctx.now())) n++;
    }
    if (c.trigger === 'customer.inactive') {
      for (const cu of await ctx.host.findAudience({ kind: 'inactive_for', days: c.inactiveDays ?? 60 })) if (await ctx.store.schedule(ctx.id(), r.id, cu.id, `${p.year}-${p.month}`, ctx.now() + c.delayMinutes * 60_000, null, ctx.now())) n++;
    }
  }
  return n;
}

/** Cron task: discover time-based triggers once a day, then turn due schedule rows into queued messages (the sender sends them). */
export async function tick(ctx: Ctx): Promise<{ discovered: number; queued: number; skipped: number; deferred: number }> {
  const rules = await ctx.store.listAutomations(true);
  const out = { discovered: await discover(ctx, rules), queued: 0, skipped: 0, deferred: 0 };
  const s = await getSettings(ctx);
  const quiet = allowedFromQuiet(s.tz, s.quietStart, s.quietEnd);
  const byId = new Map(rules.map((r) => [r.id, r]));
  for (const job of await ctx.store.claimDue(ctx.now(), 50)) {
    const rule = byId.get(job.ruleId);
    if (!rule) { await ctx.store.finishScheduled(job.id, 'skipped'); out.skipped++; continue; }
    const now = ctx.now();
    if (!isWithin(now, quiet)) { await ctx.store.reschedule(job.id, nextAllowedSend(now, quiet).getTime()); out.deferred++; continue; }
    const cfg = cfgOf(rule);
    const cust = await ctx.host.getCustomer(job.customerId);
    const e164 = cust ? normaliseIranMobile(cust.phone) : null;
    const consent = e164 ? await ctx.store.getConsent(e164) : null;
    const last = await ctx.store.lastMessageAtForRule(rule.id, job.customerId);
    if (!cust || !e164 || consent?.status !== 'opted_in' || (last !== null && now - last < cfg.cooldownDays * 86_400_000)) {
      await ctx.store.finishScheduled(job.id, 'skipped');
      out.skipped++;
      continue;
    }
    if (!(await ctx.store.getCampaign(rule.id))) {
      await ctx.store.insertCampaign({ id: rule.id, kind: 'automation', name: rule.name, status: 'sending', config: rule.config, createdBy: 'automation', createdAt: now });
    }
    const validUntil = now + cfg.validDays * 86_400_000;
    const { coupon, display } = buildCoupon({ id: ctx.id(), customerId: cust.id, campaignId: rule.id, spec: cfg, validUntil, now, settings: s, ...(ctx.random ? { random: ctx.random } : {}) });
    const { body, segments } = renderBody({ spec: cfg, name: cust.name, display, validUntil, settings: s });
    const created = await withCodeRetry(() =>
      ctx.store.tx((st) =>
        st.insertMessageWithCoupon({ id: ctx.id(), campaignId: rule.id, customerId: cust.id, dedupeKey: job.dedupeKey, phone: e164, couponId: coupon.id, body, status: 'queued', variant: null, errorClass: null, errorDetail: null, providerMessageId: null, attempts: 0, segments, queuedAt: now, nextAttemptAt: null, sentAt: null, deliveredAt: null }, coupon),
      ),
    );
    await ctx.store.finishScheduled(job.id, created ? 'done' : 'skipped');
    created ? out.queued++ : out.skipped++;
  }
  return out;
}
