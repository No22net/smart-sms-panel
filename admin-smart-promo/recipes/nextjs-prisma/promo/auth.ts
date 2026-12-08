// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// ADAPT THIS FILE: connect the promo admin API to YOUR existing admin session/roles. Never leave it returning a fixed admin.
import type { HttpReq } from './core';

export async function authorizeAdmin(req: HttpReq): Promise<{ actor: string; permissions: string[] } | null> {
  // Example with a session helper you already have:
  //   const session = await getServerSession(authOptions)          // next-auth
  //   if (!session?.user || session.user.role !== 'ADMIN') return null
  //   return { actor: session.user.id, permissions: ['promo.view', 'promo.marketing'] }
  void req;
  return null; // deny everything until you wire your own check
}
