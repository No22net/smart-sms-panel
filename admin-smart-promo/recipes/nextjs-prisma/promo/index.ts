// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// The ONLY wiring file. Everything else lives in ./core (copied unchanged from admin-smart-promo/core/ts/src).
import { createPromo, fromPrisma, type Promo } from './core';
import { prisma } from '@/lib/prisma'; // ADAPT: your PrismaClient singleton
import { authorizeAdmin } from './auth';
import { host } from './host';

const g = globalThis as unknown as { __promo?: Promise<Promo> };

/** Lazily creates one Promo per server instance (survives Next.js dev hot reloads). */
export function promo(): Promise<Promo> {
  return (g.__promo ??= (async () => {
    const p = await createPromo({
      db: fromPrisma(prisma as never, 'postgres'), // use 'sqlite' for a SQLite database
      host,
      env: process.env as Record<string, string | undefined>,
      authorizeAdmin,
      // modules: ['analytics', 'consent', 'coupons', 'sms', 'campaigns'], // default: all; dependencies are added automatically
      settings: { shopName: process.env.NEXT_PUBLIC_SHOP_NAME ?? 'My Shop', shopUrl: process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000', tz: 'Asia/Tehran', currency: 'تومان', costPerSegment: 0 },
      log: (level, msg, data) => console[level === 'info' ? 'log' : level](`[promo] ${msg}`, data ?? ''),
    });
    // Prefer running adapters/storage/schema.sql once at deploy time (prisma db execute --file ...). Set this only for quick starts:
    if (process.env.PROMO_AUTO_MIGRATE === '1') await p.migrate();
    return p;
  })());
}
