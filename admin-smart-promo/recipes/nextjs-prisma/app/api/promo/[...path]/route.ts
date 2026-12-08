// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// ONE catch-all route serves the whole module: admin API, visit beacon, short links, delivery webhook, cron.
import { promo } from '@/promo';

export const dynamic = 'force-dynamic';

async function readBody(req: Request): Promise<unknown> {
  const type = req.headers.get('content-type') ?? '';
  if (type.includes('application/json')) return req.json().catch(() => ({}));
  if (type.includes('application/x-www-form-urlencoded') || type.includes('multipart/form-data')) return Object.fromEntries((await req.formData().catch(() => new FormData())).entries());
  return undefined;
}

async function handle(req: Request, ctx: { params: Promise<{ path: string[] }> }): Promise<Response> {
  const { path } = await ctx.params;
  const url = new URL(req.url);
  const p = await promo();
  const res = await p.http({
    method: req.method,
    path: '/' + path.join('/'),
    query: Object.fromEntries(url.searchParams),
    headers: Object.fromEntries(req.headers),
    body: req.method === 'GET' ? undefined : await readBody(req),
    ip: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? req.headers.get('x-real-ip') ?? '', // only trust these behind your platform's proxy
  });
  return new Response(res.json === undefined ? null : JSON.stringify(res.json), { status: res.status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...(res.headers ?? {}) } });
}

export { handle as GET, handle as POST, handle as PUT };
