// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// Module registry = the single source of truth. modules/<id>/module.json are GENERATED from this (npm run manifests).
import { DDL } from './db/schema';

export type Auth = 'public' | 'admin' | 'cron';
export interface ModuleDef {
  id: string;
  title: string;
  description: string;
  dependsOn: string[];
  tasks: Array<{ id: string; everyMinutes: number }>;
  routes: Array<{ method: 'GET' | 'POST' | 'PUT'; path: string; auth: Auth; permission?: 'promo.view' | 'promo.marketing' }>;
  menu: Array<{ label: string; path: string }>;
  env: string[];
  hooks: string[];
  emits: string[];
  listens: string[];
}

const m = (d: Partial<ModuleDef> & Pick<ModuleDef, 'id' | 'title' | 'description'>): ModuleDef => ({ dependsOn: [], tasks: [], routes: [], menu: [], env: [], hooks: [], emits: [], listens: [], ...d });

export const MODULES: ModuleDef[] = [
  m({ id: 'analytics', title: 'Visit-hour analytics', description: 'First-party, cookie-less visit tracking, 15-minute buckets, 7x24 heatmap, peak and quiet windows.',
    tasks: [{ id: 'analytics.rollup', everyMinutes: 5 }, { id: 'analytics.purge', everyMinutes: 1440 }],
    routes: [{ method: 'POST', path: '/v', auth: 'public' }, { method: 'GET', path: '/analytics/profile', auth: 'admin', permission: 'promo.view' }],
    menu: [{ label: 'Analytics / Visit hours', path: '/admin/promo/analytics' }], env: ['PROMO_VISIT_SECRET'], hooks: ['onVisit'] }),
  m({ id: 'consent', title: 'Consent & opt-out', description: 'Per-phone marketing consent with sticky opt-out. Campaigns only reach opted-in numbers.',
    routes: [{ method: 'GET', path: '/consent/counts', auth: 'admin', permission: 'promo.view' }, { method: 'POST', path: '/consent/optin', auth: 'admin', permission: 'promo.marketing' }, { method: 'POST', path: '/consent/optout', auth: 'admin', permission: 'promo.marketing' }],
    menu: [{ label: 'Marketing / Consent', path: '/admin/promo/consent' }] }),
  m({ id: 'coupons', title: 'Smart coupons', description: 'One unique, one-time code per customer; owner-chosen time windows; hold/redeem/release; server-side validation.',
    tasks: [{ id: 'coupons.release', everyMinutes: 1 }, { id: 'coupons.expire', everyMinutes: 60 }], hooks: ['onCouponApply', 'onOrder'], emits: ['coupon.redeemed'], listens: ['order.failed', 'order.cancelled'] }),
  m({ id: 'sms', title: 'SMS sending', description: 'Provider adapters (log, Kavenegar, Melipayamak, Ghasedak, SMS.ir, Twilio), idempotent sender, delivery webhook, settings.', dependsOn: ['consent'],
    tasks: [{ id: 'sms.sender', everyMinutes: 1 }, { id: 'sms.recover', everyMinutes: 5 }, { id: 'sms.reconcile', everyMinutes: 5 }],
    routes: [{ method: 'POST', path: '/sms/webhook', auth: 'public' }, { method: 'GET', path: '/settings', auth: 'admin', permission: 'promo.view' }, { method: 'PUT', path: '/settings', auth: 'admin', permission: 'promo.marketing' }, { method: 'GET', path: '/campaigns/:id/messages', auth: 'admin', permission: 'promo.view' }],
    menu: [{ label: 'Marketing / SMS settings', path: '/admin/promo/settings' }], env: ['SMS_PROVIDER', 'SMS_API_KEY', 'SMS_USERNAME', 'SMS_PASSWORD', 'SMS_SENDER', 'SMS_ACCOUNT_SID', 'SMS_AUTH_TOKEN', 'SMS_MESSAGING_SERVICE_SID', 'SMS_BASE_URL', 'SMS_STATUS_CALLBACK_URL', 'SMS_PHONE_FORMAT', 'PROMO_WEBHOOK_SECRET'], emits: ['sms.delivered', 'sms.failed'] }),
  m({ id: 'campaigns', title: 'Campaign builder', description: 'Audience -> offer -> usable window -> message -> test send -> confirm -> send -> report.', dependsOn: ['analytics', 'coupons', 'sms'],
    routes: [
      { method: 'POST', path: '/campaigns/preview', auth: 'admin', permission: 'promo.marketing' }, { method: 'GET', path: '/campaigns', auth: 'admin', permission: 'promo.view' },
      { method: 'POST', path: '/campaigns', auth: 'admin', permission: 'promo.marketing' }, { method: 'GET', path: '/campaigns/:id', auth: 'admin', permission: 'promo.view' },
      { method: 'POST', path: '/campaigns/:id/test', auth: 'admin', permission: 'promo.marketing' }, { method: 'POST', path: '/campaigns/:id/confirm', auth: 'admin', permission: 'promo.marketing' },
      { method: 'POST', path: '/campaigns/:id/pause', auth: 'admin', permission: 'promo.marketing' }, { method: 'POST', path: '/campaigns/:id/resume', auth: 'admin', permission: 'promo.marketing' },
      { method: 'POST', path: '/campaigns/:id/cancel', auth: 'admin', permission: 'promo.marketing' }, { method: 'GET', path: '/campaigns/:id/report', auth: 'admin', permission: 'promo.view' }],
    menu: [{ label: 'Marketing / SMS campaigns', path: '/admin/promo/campaigns' }] }),
  m({ id: 'automations', title: 'Automations', description: 'Rule-driven messages: abandoned cart, birthday, win-back, thank-you after purchase. Rules are data.', dependsOn: ['campaigns'],
    tasks: [{ id: 'automations.tick', everyMinutes: 5 }], hooks: ['onCartChanged'], listens: ['cart.changed', 'order.paid'],
    routes: [{ method: 'GET', path: '/automations', auth: 'admin', permission: 'promo.view' }, { method: 'POST', path: '/automations', auth: 'admin', permission: 'promo.marketing' }, { method: 'POST', path: '/automations/:id/toggle', auth: 'admin', permission: 'promo.marketing' }],
    menu: [{ label: 'Marketing / Automations', path: '/admin/promo/automations' }] }),
  m({ id: 'experiments', title: 'Holdout & A/B tests', description: 'Deterministic holdout and A/B assignment, uplift with confidence interval, variant comparison in the campaign report.', dependsOn: ['campaigns'] }),
  m({ id: 'simulator', title: 'Campaign simulator', description: 'Estimate SMS cost, discount cost, subsidised revenue and break-even before sending.', dependsOn: ['analytics', 'campaigns'],
    routes: [{ method: 'POST', path: '/simulate', auth: 'admin', permission: 'promo.marketing' }] }),
  m({ id: 'guard', title: 'Abuse protection', description: 'Store-backed rate limits on coupon apply (per session and per account).', dependsOn: ['coupons'], tasks: [{ id: 'guard.purge', everyMinutes: 60 }] }),
  m({ id: 'shortlinks', title: 'Short links', description: 'Per-campaign tracked short link (click counts in the report).', dependsOn: ['campaigns'], routes: [{ method: 'GET', path: '/s/:code', auth: 'public' }] }),
];

export const ALL_IDS = MODULES.map((x) => x.id);
export const byId = (id: string): ModuleDef => {
  const d = MODULES.find((x) => x.id === id);
  if (!d) throw new Error(`unknown module "${id}" (known: ${ALL_IDS.join(', ')})`);
  return d;
};

/** Enabled modules + their dependencies, in install order. */
export function resolve(enabled: string[]): string[] {
  const order: string[] = [];
  const state = new Map<string, 1 | 2>();
  const visit = (id: string, trail: string[]) => {
    if (state.get(id) === 2) return;
    if (state.get(id) === 1) throw new Error(`module dependency cycle: ${[...trail, id].join(' -> ')}`);
    state.set(id, 1);
    for (const d of byId(id).dependsOn) visit(d, [...trail, id]);
    state.set(id, 2);
    order.push(id);
  };
  enabled.forEach((id) => visit(id, []));
  return order;
}

export const tablesOf = (id: string): string[] => (DDL[id] ?? []).flatMap((s) => [...s.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)].map((x) => x[1] as string));
