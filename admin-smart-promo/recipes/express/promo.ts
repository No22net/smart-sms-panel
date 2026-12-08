// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// Express glue. Copy admin-smart-promo/core/ts/src to ./core next to this file.
//   const promo = await mountPromo(app, { db: fromPg(pool), host, env: process.env, authorizeAdmin });
// Admin API: /promo/* , beacon: POST /promo/v , cron: POST /promo/_cron (Bearer PROMO_CRON_SECRET).
import express, { type Express } from 'express';
import { createPromo, type HostAdapter, type HttpReq, type Promo, type SqlExecutor } from './core';

export async function mountPromo(
  app: Express,
  o: {
    db: SqlExecutor;
    host: HostAdapter;
    env: Record<string, string | undefined>;
    authorizeAdmin: (req: HttpReq) => Promise<{ actor: string; permissions: string[] } | null> | { actor: string; permissions: string[] } | null;
    base?: string;
    migrate?: boolean;
  },
): Promise<Promo> {
  const promo = await createPromo({ db: o.db, host: o.host, env: o.env, authorizeAdmin: o.authorizeAdmin });
  if (o.migrate) await promo.migrate();
  const r = express.Router();
  r.use(express.json({ limit: '256kb' }), express.urlencoded({ extended: false }));
  r.use(async (req, res) => {
    const out = await promo.http({
      method: req.method,
      path: req.path,
      query: Object.fromEntries(Object.entries(req.query).map(([k, v]) => [k, String(v)])),
      headers: Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, Array.isArray(v) ? v.join(',') : String(v ?? '')])),
      body: req.body,
      ip: req.ip ?? '', // set app.set('trust proxy', ...) correctly behind a proxy
    });
    res.status(out.status);
    for (const [k, v] of Object.entries(out.headers ?? {})) res.setHeader(k, v);
    res.setHeader('cache-control', 'no-store');
    if (out.json === undefined) res.end();
    else res.json(out.json);
  });
  app.use(o.base ?? '/promo', r);
  return promo;
}
