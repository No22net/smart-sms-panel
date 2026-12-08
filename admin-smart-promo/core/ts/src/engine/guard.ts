// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// Abuse protection: store-backed fixed-window rate limiter (survives restarts and works across serverless instances).
import type { Ctx } from './context';

export async function rateLimit(ctx: Ctx, key: string, limits: { perMinute: number; perDay: number }): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const now = ctx.now();
  const minute = Math.floor(now / 60_000) * 60_000;
  const day = Math.floor(now / 86_400_000) * 86_400_000;
  const nMin = await ctx.store.rateHit(key, minute);
  if (nMin > limits.perMinute) return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((minute + 60_000 - now) / 1000)) };
  const nDay = await ctx.store.rateHit(`${key}:day`, day);
  if (nDay > limits.perDay) return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((day + 86_400_000 - now) / 1000)) };
  return { allowed: true, retryAfterSeconds: 0 };
}

/** Rows older than two days are useless. */
export async function purgeRate(ctx: Ctx): Promise<number> {
  return ctx.store.purgeRate(ctx.now() - 2 * 86_400_000);
}
