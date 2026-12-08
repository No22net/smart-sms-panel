// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// Context shared by every engine function + the ONE adapter the host project implements (HostAdapter, ~60 lines).
import type { RandomBytes } from '../codes';
import type { SqlStore } from '../db/store';
import type { SmsProvider } from '../provider';

export interface Customer {
  id: string;
  name: string;
  phone: string; // any format; normalised by the engine
}
export type AudienceFilter =
  | { kind: 'all' }
  | { kind: 'bought_within'; days: number }
  | { kind: 'inactive_for'; days: number }
  | { kind: 'new' }
  | { kind: 'min_orders'; count: number };

export interface HostOrder {
  id: string;
  customerId: string;
  at: number; // epoch ms
  total: number; // integer, smallest currency unit
}

export interface HostAdapter {
  /** Customers matching the filter. Do NOT filter by consent: the engine joins the consent store. */
  findAudience(filter: AudienceFilter): Promise<Customer[]>;
  getCustomer(id: string): Promise<Customer | null>;
  /** PAID orders in [from, to). Used for revenue overlay, uplift and reports. Optional but recommended. */
  ordersBetween?(from: number, to: number): Promise<HostOrder[]>;
  /** Optional: birthday automation */
  customersWithBirthday?(month: number, day: number): Promise<Customer[]>;
}

export interface Settings {
  shopName: string;
  shopUrl: string;
  tz: string;
  currency: string; // label used in messages: "Toman" / "تومان"
  locale: string; // display only
  optOutText: string;
  quietStart: string;
  quietEnd: string;
  sender: string | undefined;
  costPerSegment: number;
  maxAttempts: number;
  confirmThreshold: number;
  dailyCap: number;
  holdMinutes: number;
  retentionDays: number;
  batchSize: number;
  stuckMinutes: number;
  codePrefix: string;
  codeLength: number;
  consentTextVersion: string;
  applyPerMinute: number;
  applyPerDay: number;
  shortBaseUrl: string | undefined;
  visitSecret: string;
}

export const DEFAULT_SETTINGS: Settings = {
  shopName: 'Shop',
  shopUrl: 'https://example.com',
  tz: 'Asia/Tehran',
  currency: '',
  locale: 'fa-IR-u-ca-persian',
  optOutText: 'لغو 11',
  quietStart: '21:00',
  quietEnd: '09:00',
  sender: undefined,
  costPerSegment: 0,
  maxAttempts: 3,
  confirmThreshold: 500,
  dailyCap: 5000,
  holdMinutes: 15,
  retentionDays: 90,
  batchSize: 50,
  stuckMinutes: 15,
  codePrefix: '',
  codeLength: 8,
  consentTextVersion: 'v1',
  applyPerMinute: 10,
  applyPerDay: 50,
  shortBaseUrl: undefined,
  visitSecret: '',
};

export interface Ctx {
  store: SqlStore;
  provider: SmsProvider;
  host: HostAdapter;
  now: () => number;
  id: () => string;
  random?: RandomBytes;
  /** enabled modules (see modules.ts); gates optional behaviour such as rate limiting or experiments */
  enabled: Set<string>;
  /** overrides applied on top of DEFAULT_SETTINGS and the owner-edited settings */
  baseSettings: Partial<Settings>;
  sleep: (ms: number) => Promise<void>;
  log: (level: 'info' | 'warn' | 'error', msg: string, data?: Record<string, unknown>) => void;
}

export async function getSettings(ctx: Ctx): Promise<Settings> {
  const raw = await ctx.store.getSetting('settings');
  const saved = raw ? (JSON.parse(raw) as Partial<Settings>) : {};
  return { ...DEFAULT_SETTINGS, ...ctx.baseSettings, ...saved };
}

export async function saveSettings(ctx: Ctx, patch: Partial<Settings>, actor: string | null): Promise<Settings> {
  const raw = await ctx.store.getSetting('settings');
  const saved = raw ? (JSON.parse(raw) as Partial<Settings>) : {};
  const next = { ...saved, ...patch };
  delete (next as Partial<Settings>).visitSecret; // secrets live in env, never in the DB
  await ctx.store.setSetting('settings', JSON.stringify(next));
  await ctx.store.audit(ctx.id(), ctx.now(), actor, 'settings.updated', null, { keys: Object.keys(patch) });
  return getSettings(ctx);
}

export class PromoError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly detail?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'PromoError';
  }
}

export function createContext(p: {
  store: SqlStore;
  provider: SmsProvider;
  host: HostAdapter;
  settings?: Partial<Settings>;
  modules?: string[];
  now?: () => number;
  id?: () => string;
  random?: RandomBytes;
  log?: Ctx['log'];
}): Ctx {
  return {
    store: p.store,
    provider: p.provider,
    host: p.host,
    now: p.now ?? Date.now,
    id: p.id ?? (() => (globalThis.crypto as Crypto).randomUUID()),
    ...(p.random ? { random: p.random } : {}),
    baseSettings: p.settings ?? {},
    enabled: new Set(p.modules ?? ['analytics', 'consent', 'coupons', 'sms', 'campaigns', 'automations', 'experiments', 'simulator', 'guard', 'shortlinks']),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    log: p.log ?? (() => {}),
  };
}
