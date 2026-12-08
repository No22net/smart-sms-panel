// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// ONE cron entry point. The host calls it every minute; each task runs when its own interval has elapsed.
// A compare-and-set on promo_meta guarantees that two overlapping invocations never run the same task for the same interval.
import type { Ctx } from './context';

export interface Task {
  id: string;
  everyMinutes: number;
  run(ctx: Ctx): Promise<unknown>;
}

export async function runDue(ctx: Ctx, tasks: Task[]): Promise<Array<{ id: string; ran: boolean; result?: unknown; error?: string }>> {
  const out: Array<{ id: string; ran: boolean; result?: unknown; error?: string }> = [];
  for (const t of tasks) {
    const key = `cron:${t.id}`;
    const now = ctx.now();
    const lastRaw = await ctx.store.getMeta(key);
    const last = lastRaw === null ? null : Number(lastRaw);
    if (last !== null && now - last < t.everyMinutes * 60_000 - 5_000) { out.push({ id: t.id, ran: false }); continue; }
    if (!(await ctx.store.casMeta(key, lastRaw, String(now)))) { out.push({ id: t.id, ran: false }); continue; }
    try {
      out.push({ id: t.id, ran: true, result: await t.run(ctx) });
    } catch (e) {
      ctx.log('error', 'cron task failed', { task: t.id, error: (e as Error).message });
      out.push({ id: t.id, ran: true, error: (e as Error).message });
    }
  }
  return out;
}
