import { DatabaseSync } from 'node:sqlite';
import { fromPg, fromSqlite, type SqlExecutor } from '../src/db/executor';
import pg from 'pg';
import { after } from 'node:test';
import { createPromo, type Promo, type PromoOptions } from '../src/engine/promo';
import type { AudienceFilter, Customer, HostAdapter, HostOrder } from '../src/engine/context';
import { SmsError, type SendOptions, type SendReceipt, type SmsProvider } from '../src/provider';
import type { CampaignConfig } from '../src/engine/campaign';

export const T0 = Date.parse('2026-12-08T09:00:00Z'); // 12:30 Tehran: sending allowed (quiet is 21:00-09:00)
export const MIN = 60_000;
export const DAY = 86_400_000;

export class FakeHost implements HostAdapter {
  customers: Customer[] = [];
  orders: HostOrder[] = [];
  birthdays: Record<string, string[]> = {}; // "M-D" -> ids
  constructor(n = 0) {
    for (let i = 0; i < n; i++) this.customers.push({ id: `u${i}`, name: `Cust${i}`, phone: `0912${String(3450000 + i).padStart(7, '0')}` });
  }
  async findAudience(f: AudienceFilter): Promise<Customer[]> {
    const bought = (id: string, since = 0) => this.orders.some((o) => o.customerId === id && o.at >= since);
    switch (f.kind) {
      case 'all': return this.customers;
      case 'new': return this.customers.filter((c) => !bought(c.id));
      case 'bought_within': return this.customers.filter((c) => bought(c.id, T0 - f.days * DAY));
      case 'inactive_for': return this.customers.filter((c) => !bought(c.id, T0 - f.days * DAY));
      case 'min_orders': return this.customers.filter((c) => this.orders.filter((o) => o.customerId === c.id).length >= f.count);
    }
  }
  async getCustomer(id: string) { return this.customers.find((c) => c.id === id) ?? null; }
  async ordersBetween(from: number, to: number) { return this.orders.filter((o) => o.at >= from && o.at < to); }
  async customersWithBirthday(m: number, d: number) { return (this.birthdays[`${m}-${d}`] ?? []).map((id) => this.customers.find((c) => c.id === id)!).filter(Boolean); }
}

export class ScriptedProvider implements SmsProvider {
  id = 'scripted';
  supportsClientRef: boolean;
  calls: Array<{ to: string; text: string; ref: string }> = [];
  /** return nothing = success, or throw */
  behaviour: (n: number, to: string) => void = () => {};
  constructor(supportsClientRef = true) { this.supportsClientRef = supportsClientRef; }
  async send(to: string, text: string, o: SendOptions): Promise<SendReceipt> {
    this.calls.push({ to, text, ref: o.clientRef });
    this.behaviour(this.calls.length, to);
    return { providerMessageId: `P${this.calls.length}` };
  }
}
export const fatal = () => { throw new SmsError('no credit', 'fatal', 418); };
export const permanent = () => { throw new SmsError('bad number', 'permanent', 411); };
export const retryable = () => { throw new SmsError('timeout', 'retryable', 'network'); };

export interface Env {
  promo: Promo; host: FakeHost; provider: ScriptedProvider; clock: { now: number };
  /** run SQL directly against the test database (works on SQLite and Postgres) */
  get(sql: string, ...p: unknown[]): Promise<any>;
  all(sql: string, ...p: unknown[]): Promise<any[]>;
  tables(): Promise<string[]>;
  reopen(opts?: Partial<PromoOptions>): Promise<Promo>;
}

const PG_URL = process.env.PROMO_TEST_PG_URL;
export const BACKEND = PG_URL ? 'postgres' : 'sqlite';
let pgPool: pg.Pool | undefined;
let schemaN = 0;
async function newDb(): Promise<{ db: SqlExecutor; tables(): Promise<string[]> }> {
  if (!PG_URL) {
    const raw = new DatabaseSync(':memory:');
    const db = fromSqlite(raw);
    return { db, tables: async () => (await db.all<{ name: string }>(`SELECT name FROM sqlite_master WHERE type='table'`)).map((r) => r.name) };
  }
  pg.types.setTypeParser(20, Number);
  pg.types.setTypeParser(1700, Number);
  const admin = (pgPool ??= new pg.Pool({ connectionString: PG_URL, max: 2 }));
  const schema = `t_${process.pid}_${++schemaN}`;
  await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await admin.query(`CREATE SCHEMA ${schema}`);
  const pool = new pg.Pool({ connectionString: PG_URL, max: 6, options: `-c search_path=${schema}` });
  schemas.push({ schema, pool });
  return { db: fromPg(pool), tables: async () => (await pool.query(`SELECT table_name AS name FROM information_schema.tables WHERE table_schema = $1`, [schema])).rows.map((r: any) => r.name) };
}
const schemas: Array<{ schema: string; pool: pg.Pool }> = [];
after(() => closeAll()); // each test file runs in its own process: always drop the schemas it created
export async function closeAll() {
  for (const s of schemas) { await pgPool?.query(`DROP SCHEMA IF EXISTS ${s.schema} CASCADE`); await s.pool.end(); }
  await pgPool?.end();
}

export async function makeEnv(o: { customers?: number; optIn?: boolean; settings?: PromoOptions['settings']; modules?: string[]; env?: Record<string, string>; supportsClientRef?: boolean } = {}): Promise<Env> {
  const { db, tables } = await newDb();
  const host = new FakeHost(o.customers ?? 0);
  const provider = new ScriptedProvider(o.supportsClientRef ?? true);
  const clock = { now: T0 };
  const build = (extra: Partial<PromoOptions> = {}) =>
    createPromo({
      db, host, provider, now: () => clock.now, modules: o.modules ?? undefined,
      settings: { shopName: 'Gola', shopUrl: 'https://gola.example', currency: 'Toman', costPerSegment: 250, ...(o.settings ?? {}) },
      env: { PROMO_VISIT_SECRET: 'test-secret', PROMO_CRON_SECRET: 'cron-secret', PROMO_WEBHOOK_SECRET: 'wh-secret', ...(o.env ?? {}) },
      authorizeAdmin: (req) => {
        const h = req.headers?.['x-admin'];
        return h ? { actor: h.split(':')[0]!, permissions: (h.split(':')[1] ?? '').split(',') } : null;
      },
      ...extra,
    }) as Promise<Promo> | Promo;
  const promo = await build();
  await promo.migrate();
  if (o.optIn !== false) {
    for (const c of host.customers) {
      const { normaliseIranMobile } = await import('../src/phone');
      await promo.ctx.store.recordOptIn(`c-${c.id}`, { phone: normaliseIranMobile(c.phone)!, customerId: c.id, source: 'signup', textVersion: 'v1', now: clock.now });
    }
  }
  return {
    promo, host, provider, clock, tables,
    get: async (sql, ...p) => (await db.all(sql, p))[0],
    all: (sql, ...p) => db.all(sql, p),
    reopen: async (x) => { const p = await build(x); return p; },
  };
}

export const TEMPLATE = '{name} عزیز، {offer} با کد {code} فقط {window} تا {expiry} {link} {optout}';
export const WINDOW_1822 = { tz: 'Asia/Tehran', windows: [{ days: [1, 2, 3, 4, 5, 6, 7] as (1|2|3|4|5|6|7)[], start: '18:00', end: '22:00' }] };

export function config(over: Partial<CampaignConfig> = {}): CampaignConfig {
  return { audience: { kind: 'all' }, offer: { kind: 'shipping_free' }, schedule: WINDOW_1822, template: TEMPLATE, validUntil: T0 + 3 * DAY, ...over };
}

/** draft -> test send -> confirm */
export async function launch(e: Env, over: Partial<CampaignConfig> = {}, confirm: { confirmRecipients?: number } = {}) {
  const c = await e.promo.ctx;
  const { createDraft, testSend, confirmCampaign } = await import('../src/engine/campaign');
  const draft = await createDraft(c, { name: 'Test', config: config(over), actor: 'owner' });
  await testSend(c, { campaignId: draft.id, ownerPhone: '09120000000', actor: 'owner' });
  e.provider.calls.length = 0; // forget the test message
  const summary = await confirmCampaign(c, { campaignId: draft.id, actor: 'owner', ...confirm });
  return { id: draft.id, summary };
}
