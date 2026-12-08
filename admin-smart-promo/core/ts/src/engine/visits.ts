// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// First-party, privacy-preserving visit analytics: no cookies, no raw IP/UA stored, daily-rotating session hash, bot flag.
import { buildProfile, type Profile } from '../analytics';
import { getSettings, type Ctx } from './context';

export const BUCKET_MS = 15 * 60_000;
const BOT = /bot|crawl|spider|slurp|headless|lighthouse|pingdom|uptime|monitor|curl|wget|python-requests|facebookexternalhit|preview/i;
const SKIP = /^\/(admin|api|_next|static|favicon|robots|sitemap|health)/i;

async function hmacHex(secret: string, msg: string): Promise<string> {
  const subtle = (globalThis.crypto as Crypto).subtle;
  const key = await subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await subtle.sign('HMAC', key, new TextEncoder().encode(msg)));
  return Array.from(sig.slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sessionHash(secret: string, dayKey: string, ip: string, ua: string): Promise<string> {
  return hmacHex(`${secret}:${dayKey}`, `${ip}|${ua}`); // rotating secret: the same person is not linkable across days
}

export function referrerType(ref: string | undefined, host: string): 'direct' | 'search' | 'social' | 'other' {
  if (!ref) return 'direct';
  try {
    const h = new URL(ref).hostname;
    if (h.endsWith(host)) return 'direct';
    if (/google|bing|yahoo|duckduckgo|yandex/i.test(h)) return 'search';
    if (/instagram|facebook|t\.co|twitter|x\.com|telegram|t\.me|linkedin|youtube/i.test(h)) return 'social';
    return 'other';
  } catch {
    return 'other';
  }
}

export function deviceClass(ua: string): 'mobile' | 'tablet' | 'desktop' {
  if (/ipad|tablet/i.test(ua)) return 'tablet';
  return /mobi|android|iphone/i.test(ua) ? 'mobile' : 'desktop';
}

/** Fire-and-forget safe: never throws. The IP and UA are hashed immediately and discarded. */
export async function recordVisit(ctx: Ctx, v: { ip: string; userAgent: string; path: string; referer?: string }): Promise<boolean> {
  try {
    if (SKIP.test(v.path)) return false;
    const s = await getSettings(ctx);
    if (!s.visitSecret) return false; // refuse to run without a secret (set PROMO_VISIT_SECRET)
    const at = ctx.now();
    const day = new Date(at).toISOString().slice(0, 10);
    const host = (() => { try { return new URL(s.shopUrl).hostname; } catch { return ''; } })();
    await ctx.store.insertVisit({
      id: ctx.id(), at, sessionHash: await sessionHash(s.visitSecret, day, v.ip, v.userAgent), path: v.path.slice(0, 255),
      referrerType: referrerType(v.referer, host), device: deviceClass(v.userAgent), isBot: BOT.test(v.userAgent) || !v.userAgent,
    });
    return true;
  } catch (e) {
    ctx.log('warn', 'visit not recorded', { error: (e as Error).message });
    return false;
  }
}

/** Recompute the last 2 hours of 15-minute buckets (idempotent) and overlay paid orders when the host can provide them. */
export async function rollup(ctx: Ctx): Promise<{ rows: number; orderBuckets: number }> {
  const now = ctx.now();
  const to = (Math.floor(now / BUCKET_MS) + 1) * BUCKET_MS;
  const from = to - 2 * 3_600_000;
  const rows = await ctx.store.rollupBuckets(from, to, BUCKET_MS);
  let orderBuckets = 0;
  if (ctx.host.ordersBetween) {
    const agg = new Map<number, { n: number; rev: number }>();
    for (const o of await ctx.host.ordersBetween(from, to)) {
      const b = Math.floor(o.at / BUCKET_MS) * BUCKET_MS;
      const x = agg.get(b) ?? { n: 0, rev: 0 };
      x.n++;
      x.rev += o.total;
      agg.set(b, x);
    }
    for (const [b, x] of agg) {
      await ctx.store.addOrdersToBucket(b, x.n, x.rev);
      orderBuckets++;
    }
  }
  return { rows, orderBuckets };
}

export async function purge(ctx: Ctx): Promise<number> {
  const s = await getSettings(ctx);
  return ctx.store.purgeVisits(ctx.now() - s.retentionDays * 86_400_000);
}

export async function getProfile(ctx: Ctx, opts: { days?: number; windowHours?: number } = {}): Promise<Profile & { orders: number[]; asOf: number }> {
  const s = await getSettings(ctx);
  const days = opts.days ?? 28;
  const now = ctx.now();
  const rows = await ctx.store.buckets(now - days * 86_400_000, now + BUCKET_MS);
  const profile = buildProfile(rows.map((r) => ({ at: r.bucketStart, count: r.pageviews })), { tz: s.tz, days, ...(opts.windowHours ? { windowHours: opts.windowHours } : {}) });
  const orders = new Array<number>(24).fill(0);
  const { localParts } = await import('../windows');
  for (const r of rows) if (r.orders) orders[localParts(r.bucketStart, s.tz).hour]! += r.orders;
  return { ...profile, orders, asOf: now };
}
