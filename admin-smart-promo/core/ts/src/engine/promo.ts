// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// The facade: ONE object the host project creates. It exposes the 4 host hooks, ONE http handler (mount it on a catch-all route)
// and ONE cron handler. Everything else lives inside the promo/ folder.
import type { SqlExecutor } from '../db/executor';
import { migrate } from '../db/schema';
import { SqlStore } from '../db/store';
import { MODULES, ALL_IDS, resolve, tablesOf, type Auth, type ModuleDef } from '../modules';
import { createProvider } from '../providers/index';
import type { SmsProvider } from '../provider';
import { maskPhone } from '../phone';
import { simulate } from '../stats';
import { PRESETS, handleEvent as automationEvent, saveAutomation, tick as automationsTick } from './automations';
import { cancelCampaign, campaignReport, confirmCampaign, createDraft, pauseCampaign, previewAudience, resumeCampaign, testSend } from './campaign';
import { createContext, getSettings, PromoError, saveSettings, type AudienceFilter, type Ctx, type HostAdapter, type Settings } from './context';
import { applyCoupon, cancelOrder, confirmPayment, releaseOrder, type ApplyResult } from './coupons';
import { runDue, type Task } from './cron';
import { Bus, type PromoEvent } from './events';
import { purgeRate } from './guard';
import { handleDeliveryWebhook, reconcile, recoverStuck, runSenderTick } from './sender';
import { resolveShortLink } from './shortlinks';
import { getProfile, purge as purgeVisits, recordVisit, rollup } from './visits';

export interface HttpReq {
  method: string;
  /** path relative to the mount point, e.g. "/campaigns/123/confirm" */
  path: string;
  query?: Record<string, string>;
  headers?: Record<string, string>;
  body?: unknown;
  ip?: string;
}
export interface HttpRes {
  status: number;
  headers?: Record<string, string>;
  json?: unknown;
}
export interface PromoOptions {
  db: SqlExecutor;
  host: HostAdapter;
  env?: Record<string, string | undefined>;
  /** enabled modules (dependencies are added automatically). Default: all. */
  modules?: string[];
  provider?: SmsProvider;
  settings?: Partial<Settings>;
  /** Return the signed-in admin, or null. permissions: "promo.view", "promo.marketing". */
  authorizeAdmin?: (req: HttpReq) => Promise<{ actor: string; permissions: string[] } | null> | { actor: string; permissions: string[] } | null;
  now?: () => number;
  id?: () => string;
  log?: Ctx['log'];
}

export interface Promo {
  ctx: Ctx;
  modules: string[];
  bus: Bus;
  migrate(): Promise<string[]>;
  hooks: {
    onVisit(v: { ip: string; userAgent: string; path: string; referer?: string }): Promise<boolean>;
    onCartChanged(c: { customerId: string; cartId: string }): Promise<void>;
    onCouponApply(i: Parameters<typeof applyCoupon>[1]): Promise<ApplyResult>;
    onOrder(e: { type: 'paid'; orderId: string; customerId: string | null; total: number; code?: string; discountTotal?: number } | { type: 'failed' | 'cancelled'; orderId: string }): Promise<void>;
  };
  tasks: Task[];
  cron(): ReturnType<typeof runDue>;
  http(req: HttpReq): Promise<HttpRes>;
}

const TASKS: Record<string, (ctx: Ctx) => Promise<unknown>> = {
  'analytics.rollup': rollup,
  'analytics.purge': purgeVisits,
  'coupons.release': async (c) => c.store.releaseExpiredHolds(c.now()),
  'coupons.expire': async (c) => c.store.expireCoupons(c.now()),
  'sms.sender': runSenderTick,
  'sms.recover': recoverStuck,
  'sms.reconcile': reconcile,
  'automations.tick': automationsTick,
  'guard.purge': purgeRate,
};

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

type Handler = (p: { ctx: Ctx; req: HttpReq; params: Record<string, string>; actor: string; body: any; promo: Promo }) => Promise<HttpRes | unknown>;
const ok = (json: unknown, status = 200): HttpRes => ({ status, json });

function need<T = unknown>(b: any, k: string): T {
  if (b === null || typeof b !== 'object' || b[k] === undefined) throw new PromoError('bad_request', `missing field "${k}"`);
  return b[k] as T;
}

const HANDLERS: Record<string, Handler> = {
  'GET /analytics/profile': async ({ ctx, req }) => getProfile(ctx, { ...(req.query?.days ? { days: Number(req.query.days) } : {}), ...(req.query?.window ? { windowHours: Number(req.query.window) } : {}) }),
  'GET /consent/counts': async ({ ctx }) => ctx.store.consentCounts(),
  'POST /consent/optin': async ({ ctx, body, actor }) => {
    const { normaliseIranMobile } = await import('../phone');
    const phone = normaliseIranMobile(need<string>(body, 'phone'));
    if (!phone) throw new PromoError('invalid_phone', 'not a valid Iranian mobile number');
    const s = await getSettings(ctx);
    const r = await ctx.store.recordOptIn(ctx.id(), { phone, customerId: body.customerId ?? null, source: String(body.source ?? 'admin_import'), textVersion: String(body.textVersion ?? s.consentTextVersion), now: ctx.now() });
    await ctx.store.audit(ctx.id(), ctx.now(), actor, 'consent.optin', null, { result: r });
    return { result: r };
  },
  'POST /consent/optout': async ({ ctx, body, actor }) => {
    const { normaliseIranMobile } = await import('../phone');
    const phone = normaliseIranMobile(need<string>(body, 'phone'));
    if (!phone) throw new PromoError('invalid_phone', 'not a valid Iranian mobile number');
    await ctx.store.recordOptOut(ctx.id(), phone, ctx.now(), body.customerId ?? null);
    await ctx.store.audit(ctx.id(), ctx.now(), actor, 'consent.optout', null, null);
    return { ok: true };
  },
  'GET /settings': async ({ ctx }) => {
    const s = await getSettings(ctx);
    const { visitSecret: _hidden, ...safe } = s; // never expose secrets
    return { ...safe, providerId: ctx.provider.id, visitSecretConfigured: Boolean(s.visitSecret) };
  },
  'PUT /settings': async ({ ctx, body, actor }) => {
    const { visitSecret: _drop, ...patch } = (body ?? {}) as Partial<Settings>;
    const s = await saveSettings(ctx, patch, actor);
    const { visitSecret: _hidden, ...safe } = s;
    return safe;
  },
  'POST /campaigns/preview': async ({ ctx, body }) => {
    const p = await previewAudience(ctx, need<AudienceFilter>(body, 'audience'));
    return { candidates: p.candidates, eligible: p.eligible.length, excluded: p.excluded };
  },
  'GET /campaigns': async ({ ctx }) => ctx.store.listCampaigns(),
  'POST /campaigns': async ({ ctx, body, actor }) => ok(await createDraft(ctx, { name: need<string>(body, 'name'), config: need(body, 'config'), actor }), 201),
  'GET /campaigns/:id': async ({ ctx, params }) => {
    const c = await ctx.store.getCampaign(params.id as string);
    if (!c) throw new PromoError('not_found', 'campaign not found');
    return { ...c, counts: await ctx.store.messageCounts(c.id) };
  },
  'GET /campaigns/:id/messages': async ({ ctx, params, req }) => {
    const rows = await ctx.store.listMessages(params.id as string, Math.min(500, Number(req.query?.limit ?? 100)), Number(req.query?.offset ?? 0));
    return rows.map((r) => ({ ...r, phone: maskPhone(r.phone) })); // masked in the UI
  },
  'POST /campaigns/:id/test': async ({ ctx, params, body, actor }) => testSend(ctx, { campaignId: params.id as string, ownerPhone: need<string>(body, 'ownerPhone'), actor }),
  'POST /campaigns/:id/confirm': async ({ ctx, params, body, actor }) => confirmCampaign(ctx, { campaignId: params.id as string, actor, ...(body?.confirmRecipients !== undefined ? { confirmRecipients: Number(body.confirmRecipients) } : {}) }),
  'POST /campaigns/:id/pause': async ({ ctx, params, actor }) => ({ ok: await pauseCampaign(ctx, params.id as string, actor) }),
  'POST /campaigns/:id/resume': async ({ ctx, params, actor }) => ({ ok: await resumeCampaign(ctx, params.id as string, actor) }),
  'POST /campaigns/:id/cancel': async ({ ctx, params, actor }) => cancelCampaign(ctx, params.id as string, actor),
  'GET /campaigns/:id/report': async ({ ctx, params }) => campaignReport(ctx, params.id as string),
  'GET /automations': async ({ ctx }) => ({ rules: await ctx.store.listAutomations(), presets: PRESETS }),
  'POST /automations': async ({ ctx, body, actor }) => {
    const preset = body?.preset ? PRESETS[String(body.preset)] : undefined;
    const name = String(body?.name ?? preset?.name ?? 'Automation');
    const id = await saveAutomation(ctx, { ...(body?.id ? { id: String(body.id) } : {}), name, config: body?.config ?? (preset?.config as never), enabled: body?.enabled ?? true }, actor);
    return ok({ id }, 201);
  },
  'POST /automations/:id/toggle': async ({ ctx, params, body }) => {
    const rule = (await ctx.store.listAutomations()).find((r) => r.id === params.id);
    if (!rule) throw new PromoError('not_found', 'automation not found');
    await ctx.store.upsertAutomation({ ...rule, enabled: Boolean(body?.enabled) }, ctx.now());
    return { enabled: Boolean(body?.enabled) };
  },
  'POST /simulate': async ({ body }) => simulate(body),
};

export function createPromo(o: PromoOptions): Promise<Promo> | Promo {
  const env = o.env ?? {};
  const modules = resolve(o.modules ?? ALL_IDS);
  const store = new SqlStore(o.db);
  const provider = o.provider ?? createProvider(env);
  const ctx = createContext({
    store, provider, host: o.host, modules,
    settings: { ...(env.PROMO_VISIT_SECRET ? { visitSecret: env.PROMO_VISIT_SECRET } : {}), ...(env.SMS_SENDER ? { sender: env.SMS_SENDER } : {}), ...(o.settings ?? {}) },
    ...(o.now ? { now: o.now } : {}), ...(o.id ? { id: o.id } : {}), ...(o.log ? { log: o.log } : {}),
  });
  const bus = new Bus();
  const onErr = (err: unknown, e: PromoEvent) => ctx.log('error', 'event handler failed', { event: e.type, error: (err as Error).message });
  if (modules.includes('automations')) {
    bus.on('cart.changed', (e) => automationEvent(ctx, e));
    bus.on('order.paid', (e) => automationEvent(ctx, e));
  }
  const defs = new Map<string, ModuleDef>(MODULES.map((m) => [m.id, m]));
  const tasks: Task[] = modules.flatMap((id) => defs.get(id)!.tasks).map((t) => ({ id: t.id, everyMinutes: t.everyMinutes, run: TASKS[t.id] as (c: Ctx) => Promise<unknown> }));
  const missing = tasks.filter((t) => !t.run);
  if (missing.length) throw new Error(`no implementation for task(s): ${missing.map((t) => t.id).join(', ')}`);

  const promo: Promo = {
    ctx, modules, bus,
    migrate: () => migrate(o.db, modules, ctx.now()),
    hooks: {
      onVisit: (v) => (modules.includes('analytics') ? recordVisit(ctx, v) : Promise.resolve(false)),
      onCartChanged: (c) => bus.emit({ type: 'cart.changed', ...c, at: ctx.now() }, onErr),
      onCouponApply: (i) => applyCoupon(ctx, i),
      onOrder: async (e) => {
        const at = ctx.now();
        if (e.type === 'paid') {
          if (e.code) {
            const redeemed = await confirmPayment(ctx, { code: e.code, orderId: e.orderId, orderTotal: e.total, ...(e.discountTotal !== undefined ? { discountTotal: e.discountTotal } : {}) });
            if (!redeemed) ctx.log('warn', 'paid order carried a code that was not held by it', { orderId: e.orderId });
          }
          await bus.emit({ type: 'order.paid', customerId: e.customerId, orderId: e.orderId, total: e.total, at }, onErr);
        } else if (e.type === 'failed') {
          await releaseOrder(ctx, e.orderId);
          await bus.emit({ type: 'order.failed', orderId: e.orderId, at }, onErr);
        } else {
          await cancelOrder(ctx, e.orderId);
          await bus.emit({ type: 'order.cancelled', orderId: e.orderId, at }, onErr);
        }
      },
    },
    tasks,
    cron: () => runDue(ctx, tasks),
    http: async (req) => {
      try {
        return await route(promo, o, req, env);
      } catch (e) {
        if (e instanceof PromoError) return { status: e.code === 'not_found' ? 404 : e.code === 'forbidden' ? 403 : 400, json: { error: { code: e.code, message: e.message, ...(e.detail ? { detail: e.detail } : {}) } } };
        ctx.log('error', 'unhandled http error', { path: req.path, error: (e as Error).message });
        return { status: 500, json: { error: { code: 'internal', message: 'internal error' } } };
      }
    },
  };
  return promo;
}

const ROUTES = (modules: string[]) =>
  modules.flatMap((id) => (MODULES.find((m) => m.id === id) as ModuleDef).routes.map((r) => ({ ...r, module: id }))).map((r) => ({ ...r, re: new RegExp(`^${r.path.replace(/:[a-z]+/g, '([^/]+)')}$`), names: [...r.path.matchAll(/:([a-z]+)/g)].map((x) => x[1] as string) }));

async function route(promo: Promo, o: PromoOptions, req: HttpReq, env: Record<string, string | undefined>): Promise<HttpRes> {
  const { ctx } = promo;
  const method = req.method.toUpperCase();
  const path = req.path.replace(/\/+$/, '') || '/';

  // cron: Bearer secret, constant-time compare
  if (path === '/_cron') {
    const secret = env.PROMO_CRON_SECRET ?? '';
    const given = (req.headers?.authorization ?? req.headers?.Authorization ?? '').replace(/^Bearer\s+/i, '');
    if (!secret || !safeEqual(secret, given)) return { status: 401, json: { error: { code: 'unauthorized', message: 'bad cron secret' } } };
    return ok({ ran: await promo.cron() });
  }

  for (const r of ROUTES(promo.modules)) {
    const mt = r.re.exec(path);
    if (!mt || r.method !== method) continue;
    const params = Object.fromEntries(r.names.map((n, i) => [n, decodeURIComponent(mt[i + 1] as string)]));
    const need: Auth = r.auth;

    if (need === 'public') return publicRoute(promo, r.module, r.path, req, params, env);

    const who = o.authorizeAdmin ? await o.authorizeAdmin(req) : null;
    if (!who) return { status: 401, json: { error: { code: 'unauthorized', message: 'admin login required' } } };
    const perms = new Set(who.permissions);
    const allowed = r.permission === 'promo.view' ? perms.has('promo.view') || perms.has('promo.marketing') : perms.has('promo.marketing');
    if (!allowed) return { status: 403, json: { error: { code: 'forbidden', message: `missing permission ${r.permission ?? 'promo.marketing'}` } } };
    const h = HANDLERS[`${r.method} ${r.path}`];
    if (!h) return { status: 501, json: { error: { code: 'not_implemented', message: r.path } } };
    const out = (await h({ ctx, req, params, actor: who.actor, body: req.body ?? {}, promo })) as HttpRes | unknown;
    return out && typeof out === 'object' && 'status' in out && 'json' in (out as object) ? (out as HttpRes) : ok(out);
  }
  return { status: 404, json: { error: { code: 'not_found', message: 'no such route' } } };
}

async function publicRoute(promo: Promo, mod: string, pattern: string, req: HttpReq, params: Record<string, string>, env: Record<string, string | undefined>): Promise<HttpRes> {
  const { ctx } = promo;
  if (pattern === '/v') {
    const b = (req.body ?? {}) as { path?: string; referrer?: string };
    void promo.hooks.onVisit({ ip: req.ip ?? '', userAgent: req.headers?.['user-agent'] ?? '', path: String(b.path ?? '/'), ...(b.referrer ? { referer: String(b.referrer) } : {}) });
    return { status: 204 };
  }
  if (pattern === '/s/:code') {
    const url = await resolveShortLink(ctx, params.code as string);
    return url ? { status: 302, headers: { location: url } } : { status: 404, json: { error: { code: 'not_found', message: 'unknown link' } } };
  }
  if (pattern === '/sms/webhook') {
    const secret = env.PROMO_WEBHOOK_SECRET;
    if (!secret || !safeEqual(secret, req.query?.secret ?? '')) return { status: 401, json: { error: { code: 'unauthorized', message: 'bad webhook secret' } } };
    const n = await handleDeliveryWebhook(ctx, { headers: req.headers ?? {}, query: req.query ?? {}, body: req.body ?? {} });
    return ok({ updated: n });
  }
  void mod;
  return { status: 404, json: { error: { code: 'not_found', message: 'no such route' } } };
}

export { tablesOf };
