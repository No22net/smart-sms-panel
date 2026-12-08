// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// ADAPT THIS FILE (the one place that knows your data model). Assumed Prisma models:
//   user  { id, name, phone, birthDate? }      order { id, userId, total (integer), paidAt (DateTime?) }
// Rename the fields below if yours differ. `total` must be an integer in the smallest unit you display (Toman or Rial).
import type { AudienceFilter, Customer, HostAdapter, HostOrder } from './core';
import { prisma } from '@/lib/prisma'; // ADAPT

type Model = { findMany(args: unknown): Promise<any[]>; findUnique(args: unknown): Promise<any | null> };
const db = prisma as unknown as { user: Model; order: Model };

const toCustomer = (u: any): Customer => ({ id: String(u.id), name: u.name ?? '', phone: u.phone ?? '' });
const DAY = 86_400_000;

async function buyerIds(since?: Date): Promise<Set<string>> {
  const rows = await db.order.findMany({ where: { paidAt: since ? { gte: since } : { not: null } }, select: { userId: true } });
  return new Set(rows.map((r) => String(r.userId)));
}

async function allWithPhone(): Promise<Customer[]> {
  return (await db.user.findMany({ where: { phone: { not: null } }, select: { id: true, name: true, phone: true } })).map(toCustomer);
}

export const host: HostAdapter = {
  async findAudience(f: AudienceFilter) {
    const all = await allWithPhone();
    switch (f.kind) {
      case 'all': return all;
      case 'new': { const b = await buyerIds(); return all.filter((c) => !b.has(c.id)); }
      case 'bought_within': { const b = await buyerIds(new Date(Date.now() - f.days * DAY)); return all.filter((c) => b.has(c.id)); }
      case 'inactive_for': { const b = await buyerIds(new Date(Date.now() - f.days * DAY)); return all.filter((c) => !b.has(c.id)); }
      case 'min_orders': {
        const rows = await db.order.findMany({ where: { paidAt: { not: null } }, select: { userId: true } });
        const n = new Map<string, number>();
        rows.forEach((r) => n.set(String(r.userId), (n.get(String(r.userId)) ?? 0) + 1));
        return all.filter((c) => (n.get(c.id) ?? 0) >= f.count);
      }
    }
  },
  async getCustomer(id) {
    const u = await db.user.findUnique({ where: { id: /^\d+$/.test(id) ? Number(id) : id }, select: { id: true, name: true, phone: true } }); // ADAPT id type
    return u ? toCustomer(u) : null;
  },
  async ordersBetween(from, to): Promise<HostOrder[]> {
    const rows = await db.order.findMany({ where: { paidAt: { gte: new Date(from), lt: new Date(to) } }, select: { id: true, userId: true, total: true, paidAt: true } });
    return rows.map((o) => ({ id: String(o.id), customerId: String(o.userId), at: new Date(o.paidAt).getTime(), total: Number(o.total) }));
  },
  async customersWithBirthday(month, day) {
    // Prisma has no portable month/day filter: fetch users with a birthDate and compare in JS (fine for small shops; use raw SQL for big ones).
    const rows = await db.user.findMany({ where: { birthDate: { not: null }, phone: { not: null } }, select: { id: true, name: true, phone: true, birthDate: true } });
    return rows.filter((u) => { const d = new Date(u.birthDate); return d.getUTCMonth() + 1 === month && d.getUTCDate() === day; }).map(toCustomer);
  },
};
