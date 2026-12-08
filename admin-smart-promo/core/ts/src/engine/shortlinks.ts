// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
import type { Ctx } from './context';

/** Resolve a short code and count the click. Only http(s) targets are ever redirected to. */
export async function resolveShortLink(ctx: Ctx, code: string): Promise<string | null> {
  if (!/^[a-z0-9]{4,12}$/i.test(code)) return null;
  const url = await ctx.store.resolveShortLink(code);
  return url && /^https?:\/\//i.test(url) ? url : null;
}
