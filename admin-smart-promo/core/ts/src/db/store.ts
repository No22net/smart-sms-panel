// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// All persistence in one place, written once against SqlExecutor. Atomicity of coupon/message state changes comes from
// conditional UPDATEs (affected rows must be exactly 1), never from a prior SELECT.
import type { Coupon, CouponRules, CouponStatus } from '../types';
import { num, numOrNull, type Row, type SqlExecutor } from './executor';

export type MessageStatus = 'queued' | 'sending' | 'sent' | 'delivered' | 'failed' | 'skipped' | 'holdout' | 'unknown';
export type CampaignStatus = 'draft' | 'sending' | 'paused' | 'completed' | 'cancelled';

export interface MessageRow {
  id: string;
  campaignId: string;
  customerId: string;
  dedupeKey: string;
  phone: string;
  couponId: string | null;
  body: string;
  status: MessageStatus;
  variant: string | null;
  errorClass: string | null;
  errorDetail: string | null;
  providerMessageId: string | null;
  attempts: number;
  segments: number | null;
  queuedAt: number;
  nextAttemptAt: number | null;
  sentAt: number | null;
  deliveredAt: number | null;
}
export interface CampaignRow {
  id: string;
  kind: 'campaign' | 'automation';
  name: string;
  status: CampaignStatus;
  config: Record<string, any>;
  createdBy: string | null;
  createdAt: number;
  confirmedAt: number | null;
  pausedReason: string | null;
  completedAt: number | null;
}
export interface ConsentRow {
  phone: string;
  customerId: string | null;
  status: 'opted_in' | 'opted_out';
  source: string | null;
  textVersion: string | null;
  consentedAt: number | null;
  optedOutAt: number | null;
}
export interface BucketRow {
  bucketStart: number;
  sessions: number;
  pageviews: number;
  botPageviews: number;
  orders: number;
  revenue: number;
}
export interface AutomationRow {
  id: string;
  name: string;
  triggerType: string;
  enabled: boolean;
  config: Record<string, any>;
}

const mapCoupon = (r: Row): Coupon => ({
  id: r.id as string,
  code: r.code as string,
  customerId: r.customer_id as string,
  campaignId: (r.campaign_id as string) ?? null,
  rules: JSON.parse(r.rules as string) as CouponRules,
  validFrom: numOrNull(r.valid_from),
  validUntil: numOrNull(r.valid_until),
  status: r.status as CouponStatus,
  heldUntil: numOrNull(r.held_until),
  heldOrderId: (r.held_order_id as string) ?? null,
  redeemedAt: numOrNull(r.redeemed_at),
  redeemedOrderId: (r.redeemed_order_id as string) ?? null,
  isTest: num(r.is_test) === 1,
  createdAt: num(r.created_at),
});
const mapMessage = (r: Row): MessageRow => ({
  id: r.id as string,
  campaignId: r.campaign_id as string,
  customerId: r.customer_id as string,
  dedupeKey: r.dedupe_key as string,
  phone: r.phone as string,
  couponId: (r.coupon_id as string) ?? null,
  body: (r.body as string) ?? '',
  status: r.status as MessageStatus,
  variant: (r.variant as string) ?? null,
  errorClass: (r.error_class as string) ?? null,
  errorDetail: (r.error_detail as string) ?? null,
  providerMessageId: (r.provider_message_id as string) ?? null,
  attempts: num(r.attempts),
  segments: numOrNull(r.segments),
  queuedAt: num(r.queued_at),
  nextAttemptAt: numOrNull(r.next_attempt_at),
  sentAt: numOrNull(r.sent_at),
  deliveredAt: numOrNull(r.delivered_at),
});
const mapCampaign = (r: Row): CampaignRow => ({
  id: r.id as string,
  kind: r.kind as 'campaign' | 'automation',
  name: (r.name as string) ?? '',
  status: r.status as CampaignStatus,
  config: JSON.parse(r.config as string),
  createdBy: (r.created_by as string) ?? null,
  createdAt: num(r.created_at),
  confirmedAt: numOrNull(r.confirmed_at),
  pausedReason: (r.paused_reason as string) ?? null,
  completedAt: numOrNull(r.completed_at),
});

export class CodeCollision extends Error {
  constructor() {
    super('coupon code collision');
  }
}

export class SqlStore {
  constructor(public readonly db: SqlExecutor) {}

  tx<T>(fn: (s: SqlStore) => Promise<T>): Promise<T> {
    if (!this.db.transaction) return fn(this);
    return this.db.transaction((x) => fn(new SqlStore(x)));
  }

  // ---------- settings / meta / audit
  async getSetting(k: string): Promise<string | null> {
    return ((await this.db.all<{ v: string }>(`SELECT v FROM promo_settings WHERE k = ?`, [k]))[0]?.v) ?? null;
  }
  async setSetting(k: string, v: string): Promise<void> {
    await this.db.run(`INSERT INTO promo_settings (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v`, [k, v]);
  }
  async getMeta(k: string): Promise<string | null> {
    return ((await this.db.all<{ v: string }>(`SELECT v FROM promo_meta WHERE k = ?`, [k]))[0]?.v) ?? null;
  }
  async setMeta(k: string, v: string): Promise<void> {
    await this.db.run(`INSERT INTO promo_meta (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v`, [k, v]);
  }
  async audit(id: string, at: number, actor: string | null, type: string, subject: string | null, data?: unknown): Promise<void> {
    await this.db.run(`INSERT INTO promo_events (id, at, actor, type, subject, data) VALUES (?, ?, ?, ?, ?, ?)`, [id, at, actor, type, subject, data === undefined ? null : JSON.stringify(data)]);
  }
  async auditList(type: string, limit = 100): Promise<Array<{ at: number; actor: string | null; subject: string | null; data: unknown }>> {
    const rows = await this.db.all(`SELECT at, actor, subject, data FROM promo_events WHERE type = ? ORDER BY at DESC LIMIT ?`, [type, limit]);
    return rows.map((r) => ({ at: num(r.at), actor: (r.actor as string) ?? null, subject: (r.subject as string) ?? null, data: r.data ? JSON.parse(r.data as string) : null }));
  }

  // ---------- analytics
  async insertVisit(v: { id: string; at: number; sessionHash: string; path: string; referrerType: string; device: string; isBot: boolean }): Promise<void> {
    await this.db.run(`INSERT INTO promo_visit_events (id, occurred_at, session_hash, path, referrer_type, device, is_bot) VALUES (?, ?, ?, ?, ?, ?, ?)`, [v.id, v.at, v.sessionHash, v.path, v.referrerType, v.device, v.isBot ? 1 : 0]);
  }
  /** Recompute the buckets that overlap [from, to) from raw events. Idempotent (values are recomputed, not incremented). */
  async rollupBuckets(from: number, to: number, bucketMs: number): Promise<number> {
    return this.db.run(
      `INSERT INTO promo_visit_buckets (bucket_start, sessions, pageviews, bot_pageviews, orders, revenue)
       SELECT (occurred_at / ${bucketMs}) * ${bucketMs} AS b,
              COUNT(DISTINCT CASE WHEN is_bot = 0 THEN session_hash END),
              SUM(CASE WHEN is_bot = 0 THEN 1 ELSE 0 END),
              SUM(CASE WHEN is_bot = 1 THEN 1 ELSE 0 END), 0, 0
       FROM promo_visit_events WHERE occurred_at >= ? AND occurred_at < ? GROUP BY b
       ON CONFLICT (bucket_start) DO UPDATE SET sessions = excluded.sessions, pageviews = excluded.pageviews, bot_pageviews = excluded.bot_pageviews`,
      [from, to],
    );
  }
  async addOrdersToBucket(bucketStart: number, orders: number, revenue: number): Promise<void> {
    await this.db.run(
      `INSERT INTO promo_visit_buckets (bucket_start, orders, revenue) VALUES (?, ?, ?) ON CONFLICT (bucket_start) DO UPDATE SET orders = excluded.orders, revenue = excluded.revenue`,
      [bucketStart, orders, revenue],
    );
  }
  async purgeVisits(before: number): Promise<number> {
    return this.db.run(`DELETE FROM promo_visit_events WHERE occurred_at < ?`, [before]);
  }
  async buckets(from: number, to: number): Promise<BucketRow[]> {
    const rows = await this.db.all(`SELECT * FROM promo_visit_buckets WHERE bucket_start >= ? AND bucket_start < ? ORDER BY bucket_start`, [from, to]);
    return rows.map((r) => ({ bucketStart: num(r.bucket_start), sessions: num(r.sessions), pageviews: num(r.pageviews), botPageviews: num(r.bot_pageviews), orders: num(r.orders), revenue: num(r.revenue) }));
  }

  // ---------- consent (opt-out is sticky)
  async getConsent(phone: string): Promise<ConsentRow | null> {
    const r = (await this.db.all(`SELECT * FROM promo_consent WHERE phone = ?`, [phone]))[0];
    return r ? { phone, customerId: (r.customer_id as string) ?? null, status: r.status as ConsentRow['status'], source: (r.source as string) ?? null, textVersion: (r.text_version as string) ?? null, consentedAt: numOrNull(r.consented_at), optedOutAt: numOrNull(r.opted_out_at) } : null;
  }
  /** Returns 'opted_in' or 'sticky_opted_out' (an opted-out number is never re-subscribed by an import). */
  async recordOptIn(id: string, p: { phone: string; customerId?: string | null; source: string; textVersion: string; now: number }): Promise<'opted_in' | 'sticky_opted_out'> {
    const existing = await this.getConsent(p.phone);
    if (existing?.status === 'opted_out') return 'sticky_opted_out';
    await this.db.run(
      `INSERT INTO promo_consent (id, customer_id, phone, status, source, text_version, consented_at) VALUES (?, ?, ?, 'opted_in', ?, ?, ?)
       ON CONFLICT (phone) DO UPDATE SET customer_id = COALESCE(excluded.customer_id, promo_consent.customer_id), source = excluded.source, text_version = excluded.text_version, consented_at = excluded.consented_at
       WHERE promo_consent.status = 'opted_in'`,
      [id, p.customerId ?? null, p.phone, p.source, p.textVersion, p.now],
    );
    return 'opted_in';
  }
  async recordOptOut(id: string, phone: string, now: number, customerId: string | null = null): Promise<void> {
    await this.db.run(
      `INSERT INTO promo_consent (id, customer_id, phone, status, source, opted_out_at) VALUES (?, ?, ?, 'opted_out', 'opt_out', ?)
       ON CONFLICT (phone) DO UPDATE SET status = 'opted_out', opted_out_at = excluded.opted_out_at`,
      [id, customerId, phone, now],
    );
  }
  async consentStatuses(phones: string[]): Promise<Map<string, 'opted_in' | 'opted_out'>> {
    const out = new Map<string, 'opted_in' | 'opted_out'>();
    for (let i = 0; i < phones.length; i += 400) {
      const chunk = phones.slice(i, i + 400);
      const rows = await this.db.all(`SELECT phone, status FROM promo_consent WHERE phone IN (${chunk.map(() => '?').join(',')})`, chunk);
      for (const r of rows) out.set(r.phone as string, r.status as 'opted_in' | 'opted_out');
    }
    return out;
  }
  async consentCounts(): Promise<{ opted_in: number; opted_out: number }> {
    const rows = await this.db.all(`SELECT status, COUNT(*) AS n FROM promo_consent GROUP BY status`);
    const c = { opted_in: 0, opted_out: 0 };
    for (const r of rows) c[r.status as 'opted_in' | 'opted_out'] = num(r.n);
    return c;
  }

  // ---------- coupons
  async insertCoupon(c: Coupon): Promise<void> {
    try {
      await this.db.run(
        `INSERT INTO promo_coupons (id, code, customer_id, campaign_id, rules, valid_from, valid_until, status, is_test, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [c.id, c.code, c.customerId, c.campaignId, JSON.stringify(c.rules), c.validFrom, c.validUntil, c.status, c.isTest ? 1 : 0, c.createdAt],
      );
    } catch (e) {
      if (/unique|duplicate/i.test(String((e as Error).message)) && /code/i.test(String((e as Error).message))) throw new CodeCollision();
      throw e;
    }
  }
  async getCouponByCode(code: string): Promise<Coupon | null> {
    const r = (await this.db.all(`SELECT * FROM promo_coupons WHERE code = ?`, [code]))[0];
    return r ? mapCoupon(r) : null;
  }
  async getCoupon(id: string): Promise<Coupon | null> {
    const r = (await this.db.all(`SELECT * FROM promo_coupons WHERE id = ?`, [id]))[0];
    return r ? mapCoupon(r) : null;
  }
  /** reserved -> issued (when the SMS is accepted) */
  async markIssued(id: string): Promise<boolean> {
    return (await this.db.run(`UPDATE promo_coupons SET status = 'issued' WHERE id = ? AND status = 'reserved'`, [id])) === 1;
  }
  async voidCoupon(id: string): Promise<boolean> {
    return (await this.db.run(`UPDATE promo_coupons SET status = 'void' WHERE id = ? AND status IN ('reserved','issued')`, [id])) === 1;
  }
  async voidUnsentCouponsOfCampaign(campaignId: string): Promise<number> {
    return this.db.run(`UPDATE promo_coupons SET status = 'void' WHERE campaign_id = ? AND status = 'reserved'`, [campaignId]);
  }
  /** Exactly one concurrent caller wins. Re-applying to the same order, or taking over a lapsed hold, also succeeds. */
  async holdCoupon(p: { id: string; customerId: string; orderId: string; now: number; holdUntil: number }): Promise<boolean> {
    const n = await this.db.run(
      `UPDATE promo_coupons SET status = 'held', held_until = ?, held_order_id = ?
       WHERE id = ? AND customer_id = ?
         AND (status = 'issued' OR (status = 'held' AND (held_order_id = ? OR held_until <= ?)))
         AND (valid_from IS NULL OR valid_from <= ?) AND (valid_until IS NULL OR valid_until > ?)`,
      [p.holdUntil, p.orderId, p.id, p.customerId, p.orderId, p.now, p.now, p.now],
    );
    return n === 1;
  }
  async redeemCoupon(p: { id: string; orderId: string; now: number; discountTotal?: number; orderTotal?: number }): Promise<boolean> {
    const n = await this.db.run(
      `UPDATE promo_coupons SET status = 'redeemed', redeemed_at = ?, redeemed_order_id = ?, held_until = NULL, discount_total = ?, order_total = ?
       WHERE id = ? AND status = 'held' AND held_order_id = ?`,
      [p.now, p.orderId, p.discountTotal ?? null, p.orderTotal ?? null, p.id, p.orderId],
    );
    return n === 1;
  }
  async releaseOrder(orderId: string, now: number): Promise<number> {
    return this.db.run(
      `UPDATE promo_coupons SET status = 'issued', held_until = NULL, held_order_id = NULL
       WHERE held_order_id = ? AND status = 'held' AND (valid_until IS NULL OR valid_until > ?)`,
      [orderId, now],
    );
  }
  async releaseExpiredHolds(now: number): Promise<number> {
    return this.db.run(
      `UPDATE promo_coupons SET status = 'issued', held_until = NULL, held_order_id = NULL
       WHERE status = 'held' AND held_until < ? AND (valid_until IS NULL OR valid_until > ?)`,
      [now, now],
    );
  }
  async expireCoupons(now: number): Promise<number> {
    return this.db.run(
      `UPDATE promo_coupons SET status = 'expired', held_until = NULL, held_order_id = NULL
       WHERE valid_until IS NOT NULL AND valid_until <= ? AND (status = 'issued' OR (status = 'held' AND held_until < ?))`,
      [now, now],
    );
  }
  /** Owner policy on cancellations/refunds: restore only while the code is still within its absolute validity. */
  async restoreRedeemed(orderId: string, now: number): Promise<number> {
    return this.db.run(
      `UPDATE promo_coupons SET status = 'issued', redeemed_at = NULL, redeemed_order_id = NULL, held_order_id = NULL, held_until = NULL
       WHERE redeemed_order_id = ? AND status = 'redeemed' AND (valid_until IS NULL OR valid_until > ?)`,
      [orderId, now],
    );
  }
  async logAttempt(id: string, at: number, codeTried: string, customerId: string | null, result: string, reason: string | null): Promise<void> {
    await this.db.run(`INSERT INTO promo_coupon_attempts (id, at, code_tried, customer_id, result, reason) VALUES (?, ?, ?, ?, ?, ?)`, [id, at, codeTried.slice(0, 24), customerId, result, reason]);
  }
  async couponCounts(campaignId: string): Promise<Record<string, number>> {
    const rows = await this.db.all(`SELECT status, COUNT(*) AS n FROM promo_coupons WHERE campaign_id = ? AND is_test = 0 GROUP BY status`, [campaignId]);
    return Object.fromEntries(rows.map((r) => [r.status as string, num(r.n)]));
  }
  async redemptionTotals(campaignId: string): Promise<{ redeemed: number; discount: number; orderTotal: number }> {
    const r = (await this.db.all(`SELECT COUNT(*) AS n, COALESCE(SUM(discount_total),0) AS d, COALESCE(SUM(order_total),0) AS o FROM promo_coupons WHERE campaign_id = ? AND status = 'redeemed' AND is_test = 0`, [campaignId]))[0] as Row;
    return { redeemed: num(r.n), discount: num(r.d), orderTotal: num(r.o) };
  }
  async redeemedByCustomer(campaignId: string): Promise<Set<string>> {
    const rows = await this.db.all(`SELECT DISTINCT customer_id FROM promo_coupons WHERE campaign_id = ? AND status = 'redeemed' AND is_test = 0`, [campaignId]);
    return new Set(rows.map((r) => r.customer_id as string));
  }
  async failedAttempts(since: number): Promise<number> {
    return num((await this.db.all(`SELECT COUNT(*) AS n FROM promo_coupon_attempts WHERE at >= ? AND result <> 'ok'`, [since]))[0]?.n);
  }

  // ---------- campaigns
  async insertCampaign(c: Omit<CampaignRow, 'confirmedAt' | 'pausedReason' | 'completedAt'>): Promise<void> {
    await this.db.run(`INSERT INTO promo_campaigns (id, kind, name, status, config, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`, [c.id, c.kind, c.name, c.status, JSON.stringify(c.config), c.createdBy, c.createdAt]);
  }
  async getCampaign(id: string): Promise<CampaignRow | null> {
    const r = (await this.db.all(`SELECT * FROM promo_campaigns WHERE id = ?`, [id]))[0];
    return r ? mapCampaign(r) : null;
  }
  async updateCampaignConfig(id: string, config: Record<string, unknown>): Promise<void> {
    await this.db.run(`UPDATE promo_campaigns SET config = ? WHERE id = ?`, [JSON.stringify(config), id]);
  }
  async transitionCampaign(id: string, from: CampaignStatus[], to: CampaignStatus, patch: { reason?: string | null; now?: number } = {}): Promise<boolean> {
    const n = await this.db.run(
      `UPDATE promo_campaigns SET status = ?, paused_reason = ?, confirmed_at = CASE WHEN ? = 'sending' AND confirmed_at IS NULL THEN ? ELSE confirmed_at END,
         completed_at = CASE WHEN ? IN ('completed','cancelled') THEN ? ELSE completed_at END
       WHERE id = ? AND status IN (${from.map(() => '?').join(',')})`,
      [to, patch.reason ?? null, to, patch.now ?? null, to, patch.now ?? null, id, ...from],
    );
    return n === 1;
  }
  async listCampaigns(limit = 50): Promise<CampaignRow[]> {
    return (await this.db.all(`SELECT * FROM promo_campaigns ORDER BY created_at DESC LIMIT ?`, [limit])).map(mapCampaign);
  }
  async sendingCampaigns(): Promise<CampaignRow[]> {
    return (await this.db.all(`SELECT * FROM promo_campaigns WHERE status = 'sending'`)).map(mapCampaign);
  }
  async recentCampaignsFor(customerIds: string[], since: number, excludeId: string): Promise<number> {
    if (!customerIds.length) return 0;
    const ids = customerIds.slice(0, 400);
    return num((await this.db.all(
      `SELECT COUNT(DISTINCT customer_id) AS n FROM promo_messages WHERE queued_at >= ? AND campaign_id <> ? AND status <> 'holdout' AND customer_id IN (${ids.map(() => '?').join(',')})`,
      [since, excludeId, ...ids],
    ))[0]?.n);
  }

  async reconcileCoupons(): Promise<number> {
    return this.db.run(`UPDATE promo_coupons SET status = 'issued' WHERE status = 'reserved' AND id IN (SELECT coupon_id FROM promo_messages WHERE coupon_id IS NOT NULL AND status IN ('sent','delivered'))`);
  }
  async voidCouponsOfFailedMessages(): Promise<number> {
    return this.db.run(`UPDATE promo_coupons SET status = 'void' WHERE status = 'reserved' AND id IN (SELECT coupon_id FROM promo_messages WHERE coupon_id IS NOT NULL AND status IN ('failed','skipped'))`);
  }
  /** compare-and-set on promo_meta: at most one cron invocation wins an interval */
  async casMeta(k: string, expected: string | null, next: string): Promise<boolean> {
    if (expected === null) return (await this.db.run(`INSERT INTO promo_meta (k, v) VALUES (?, ?) ON CONFLICT (k) DO NOTHING`, [k, next])) === 1;
    return (await this.db.run(`UPDATE promo_meta SET v = ? WHERE k = ? AND v = ?`, [next, k, expected])) === 1;
  }

  // ---------- messages
  /** Writes message rows (and their reserved coupons) for a batch; the unique key makes a re-run harmless. */
  async insertMessageWithCoupon(m: MessageRow, coupon: Coupon | null): Promise<boolean> {
    const n = await this.db.run(
      `INSERT INTO promo_messages (id, campaign_id, customer_id, dedupe_key, phone, coupon_id, body, status, variant, attempts, segments, queued_at, next_attempt_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
       ON CONFLICT (campaign_id, customer_id, dedupe_key) DO NOTHING`,
      [m.id, m.campaignId, m.customerId, m.dedupeKey, m.phone, m.couponId, m.body, m.status, m.variant, m.segments, m.queuedAt, m.nextAttemptAt],
    );
    if (n === 1 && coupon) await this.insertCoupon(coupon); // only when the message row is new: a re-run never leaves orphan coupons
    return n === 1;
  }
  async claimQueued(limit: number, now: number, token: string): Promise<MessageRow[]> {
    await this.db.run(
      `UPDATE promo_messages SET status = 'sending', claim_token = ?, claimed_at = ?, attempts = attempts + 1
       WHERE status = 'queued' AND id IN (
         SELECT m.id FROM promo_messages m JOIN promo_campaigns c ON c.id = m.campaign_id
         WHERE m.status = 'queued' AND c.status = 'sending' AND (m.next_attempt_at IS NULL OR m.next_attempt_at <= ?)
         ORDER BY m.queued_at, m.id LIMIT ?)`,
      [token, now, now, limit],
    );
    return (await this.db.all(`SELECT * FROM promo_messages WHERE claim_token = ? AND status = 'sending'`, [token])).map(mapMessage);
  }
  async markSent(id: string, providerMessageId: string, now: number): Promise<boolean> {
    return (await this.db.run(`UPDATE promo_messages SET status = 'sent', provider_message_id = ?, sent_at = ?, error_class = NULL, error_detail = NULL WHERE id = ? AND status = 'sending'`, [providerMessageId, now, id])) === 1;
  }
  async requeue(id: string, nextAttemptAt: number, errorClass: string | null, detail: string | null, countAttempt: boolean): Promise<boolean> {
    return (await this.db.run(
      `UPDATE promo_messages SET status = 'queued', next_attempt_at = ?, error_class = ?, error_detail = ?, attempts = CASE WHEN ? = 1 THEN attempts ELSE attempts - 1 END WHERE id = ? AND status = 'sending'`,
      [nextAttemptAt, errorClass, detail, countAttempt ? 1 : 0, id],
    )) === 1;
  }
  async failMessage(id: string, errorClass: string, detail: string): Promise<boolean> {
    return (await this.db.run(`UPDATE promo_messages SET status = 'failed', error_class = ?, error_detail = ? WHERE id = ? AND status = 'sending'`, [errorClass, detail.slice(0, 200), id])) === 1;
  }
  async skipMessage(id: string, reason: string): Promise<boolean> {
    return (await this.db.run(`UPDATE promo_messages SET status = 'skipped', error_detail = ? WHERE id = ? AND status IN ('queued','sending')`, [reason, id])) === 1;
  }
  async skipQueuedOfCampaign(campaignId: string, reason: string): Promise<number> {
    return this.db.run(`UPDATE promo_messages SET status = 'skipped', error_detail = ? WHERE campaign_id = ? AND status = 'queued'`, [reason, campaignId]);
  }
  /** Rows stuck in `sending` (crashed worker). Requeue only when the provider de-duplicates by clientRef; otherwise `unknown`. */
  async recoverStuck(olderThan: number, requeue: boolean): Promise<number> {
    return this.db.run(
      requeue
        ? `UPDATE promo_messages SET status = 'queued', next_attempt_at = NULL WHERE status = 'sending' AND claimed_at < ?`
        : `UPDATE promo_messages SET status = 'unknown', error_detail = 'worker stopped mid-send; delivery unknown' WHERE status = 'sending' AND claimed_at < ?`,
      [olderThan],
    );
  }
  async applyDelivery(providerMessageId: string, status: 'sent' | 'delivered' | 'failed', at: number, errorCode?: string): Promise<number> {
    if (status === 'delivered') return this.db.run(`UPDATE promo_messages SET status = 'delivered', delivered_at = ? WHERE provider_message_id = ? AND status IN ('sent','unknown')`, [at, providerMessageId]);
    if (status === 'failed') return this.db.run(`UPDATE promo_messages SET status = 'failed', error_class = 'permanent', error_detail = ? WHERE provider_message_id = ? AND status IN ('sent','unknown')`, [`delivery failed${errorCode ? ` (${errorCode})` : ''}`, providerMessageId]);
    return 0;
  }
  async messageCounts(campaignId: string): Promise<Record<string, number>> {
    const rows = await this.db.all(`SELECT status, COUNT(*) AS n FROM promo_messages WHERE campaign_id = ? GROUP BY status`, [campaignId]);
    return Object.fromEntries(rows.map((r) => [r.status as string, num(r.n)]));
  }
  async messageCountsByVariant(campaignId: string): Promise<Array<{ variant: string | null; status: string; n: number }>> {
    return (await this.db.all(`SELECT variant, status, COUNT(*) AS n FROM promo_messages WHERE campaign_id = ? GROUP BY variant, status`, [campaignId])).map((r) => ({ variant: (r.variant as string) ?? null, status: r.status as string, n: num(r.n) }));
  }
  async listMessages(campaignId: string, limit = 100, offset = 0): Promise<MessageRow[]> {
    return (await this.db.all(`SELECT * FROM promo_messages WHERE campaign_id = ? ORDER BY queued_at, id LIMIT ? OFFSET ?`, [campaignId, limit, offset])).map(mapMessage);
  }
  async customersOfCampaign(campaignId: string, statuses: MessageStatus[]): Promise<Array<{ customerId: string; variant: string | null; status: string }>> {
    const rows = await this.db.all(`SELECT customer_id, variant, status FROM promo_messages WHERE campaign_id = ? AND status IN (${statuses.map(() => '?').join(',')})`, [campaignId, ...statuses]);
    return rows.map((r) => ({ customerId: r.customer_id as string, variant: (r.variant as string) ?? null, status: r.status as string }));
  }
  async sentToday(since: number): Promise<number> {
    return num((await this.db.all(`SELECT COUNT(*) AS n FROM promo_messages WHERE queued_at >= ? AND status NOT IN ('holdout','skipped')`, [since]))[0]?.n);
  }
  async unfinishedCount(campaignId: string): Promise<number> {
    return num((await this.db.all(`SELECT COUNT(*) AS n FROM promo_messages WHERE campaign_id = ? AND status IN ('queued','sending')`, [campaignId]))[0]?.n);
  }

  // ---------- automations
  async upsertAutomation(a: AutomationRow, now: number): Promise<void> {
    await this.db.run(
      `INSERT INTO promo_automations (id, name, trigger_type, enabled, config, created_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET name = excluded.name, trigger_type = excluded.trigger_type, enabled = excluded.enabled, config = excluded.config`,
      [a.id, a.name, a.triggerType, a.enabled ? 1 : 0, JSON.stringify(a.config), now],
    );
  }
  async listAutomations(onlyEnabled = false): Promise<AutomationRow[]> {
    const rows = await this.db.all(`SELECT * FROM promo_automations ${onlyEnabled ? 'WHERE enabled = 1' : ''} ORDER BY created_at`);
    return rows.map((r) => ({ id: r.id as string, name: r.name as string, triggerType: r.trigger_type as string, enabled: num(r.enabled) === 1, config: JSON.parse(r.config as string) }));
  }
  async schedule(id: string, ruleId: string, customerId: string, dedupeKey: string, runAt: number, payload: unknown, now: number): Promise<boolean> {
    return (await this.db.run(
      `INSERT INTO promo_scheduled (id, rule_id, customer_id, dedupe_key, run_at, status, payload, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)
       ON CONFLICT (rule_id, customer_id, dedupe_key) DO NOTHING`,
      [id, ruleId, customerId, dedupeKey, runAt, JSON.stringify(payload ?? null), now],
    )) === 1;
  }
  async cancelPending(customerId: string, ruleIds: string[]): Promise<number> {
    if (!ruleIds.length) return 0;
    return this.db.run(`UPDATE promo_scheduled SET status = 'cancelled' WHERE customer_id = ? AND status = 'pending' AND rule_id IN (${ruleIds.map(() => '?').join(',')})`, [customerId, ...ruleIds]);
  }
  async claimDue(now: number, limit: number): Promise<Array<{ id: string; ruleId: string; customerId: string; dedupeKey: string; payload: any }>> {
    const rows = await this.db.all(`SELECT * FROM promo_scheduled WHERE status = 'pending' AND run_at <= ? ORDER BY run_at LIMIT ?`, [now, limit]);
    const out = [];
    for (const r of rows) {
      if ((await this.db.run(`UPDATE promo_scheduled SET status = 'running' WHERE id = ? AND status = 'pending'`, [r.id])) === 1) {
        out.push({ id: r.id as string, ruleId: r.rule_id as string, customerId: r.customer_id as string, dedupeKey: r.dedupe_key as string, payload: r.payload ? JSON.parse(r.payload as string) : null });
      }
    }
    return out;
  }
  async reschedule(id: string, runAt: number): Promise<void> {
    await this.db.run(`UPDATE promo_scheduled SET status = 'pending', run_at = ? WHERE id = ?`, [runAt, id]);
  }
  async finishScheduled(id: string, status: 'done' | 'skipped' | 'failed'): Promise<void> {
    await this.db.run(`UPDATE promo_scheduled SET status = ? WHERE id = ?`, [status, id]);
  }
  async lastMessageAtForRule(ruleId: string, customerId: string): Promise<number | null> {
    return numOrNull((await this.db.all(`SELECT MAX(queued_at) AS t FROM promo_messages WHERE campaign_id = ? AND customer_id = ? AND status <> 'holdout'`, [ruleId, customerId]))[0]?.t);
  }

  // ---------- shortlinks / rate
  async createShortLink(code: string, url: string, campaignId: string | null, now: number): Promise<boolean> {
    return (await this.db.run(`INSERT INTO promo_shortlinks (code, url, campaign_id, clicks, created_at) VALUES (?, ?, ?, 0, ?) ON CONFLICT (code) DO NOTHING`, [code, url, campaignId, now])) === 1;
  }
  async resolveShortLink(code: string): Promise<string | null> {
    const r = (await this.db.all(`SELECT url FROM promo_shortlinks WHERE code = ?`, [code]))[0];
    if (!r) return null;
    await this.db.run(`UPDATE promo_shortlinks SET clicks = clicks + 1 WHERE code = ?`, [code]);
    return r.url as string;
  }
  async shortLinkClicks(campaignId: string): Promise<number> {
    return num((await this.db.all(`SELECT COALESCE(SUM(clicks),0) AS n FROM promo_shortlinks WHERE campaign_id = ?`, [campaignId]))[0]?.n);
  }
  async rateHit(key: string, windowStart: number): Promise<number> {
    await this.db.run(`INSERT INTO promo_rate (k, window_start, n) VALUES (?, ?, 1) ON CONFLICT (k, window_start) DO UPDATE SET n = promo_rate.n + 1`, [key, windowStart]);
    return num((await this.db.all(`SELECT n FROM promo_rate WHERE k = ? AND window_start = ?`, [key, windowStart]))[0]?.n);
  }
  async rateSum(key: string, from: number): Promise<number> {
    return num((await this.db.all(`SELECT COALESCE(SUM(n),0) AS n FROM promo_rate WHERE k = ? AND window_start >= ?`, [key, from]))[0]?.n);
  }
  async purgeRate(before: number): Promise<number> {
    return this.db.run(`DELETE FROM promo_rate WHERE window_start < ?`, [before]);
  }
}
