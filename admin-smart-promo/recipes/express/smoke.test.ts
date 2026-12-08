import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { fromSqlite } from './core';
import { mountPromo } from './promo';

test('express recipe: mounts the whole module on one prefix', async () => {
  const app = express();
  const host = { findAudience: async () => [], getCustomer: async () => null };
  const promo = await mountPromo(app, {
    db: fromSqlite(new DatabaseSync(':memory:')), host, migrate: true,
    env: { PROMO_CRON_SECRET: 'c'.repeat(32), PROMO_VISIT_SECRET: 'v'.repeat(32), PROMO_WEBHOOK_SECRET: 'w'.repeat(32) },
    authorizeAdmin: (req) => (req.headers?.['x-admin'] ? { actor: 'a', permissions: ['promo.marketing', 'promo.view'] } : null),
  });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/promo`;
  try {
    assert.equal((await fetch(`${base}/campaigns`)).status, 401);
    const ok = await fetch(`${base}/campaigns`, { headers: { 'x-admin': '1' } });
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), []);
    const bad = await fetch(`${base}/campaigns`, { method: 'POST', headers: { 'x-admin': '1', 'content-type': 'application/json' }, body: JSON.stringify({ name: 'x', config: { template: 'no code' } }) });
    assert.equal(bad.status, 400);
    assert.equal((await fetch(`${base}/_cron`, { method: 'POST' })).status, 401);
    const cron = await fetch(`${base}/_cron`, { method: 'POST', headers: { authorization: `Bearer ${'c'.repeat(32)}` } });
    assert.equal(cron.status, 200);
    assert.equal((await fetch(`${base}/v`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: '/x' }) })).status, 204);
    assert.equal((await fetch(`${base}/nope`, { headers: { 'x-admin': '1' } })).status, 404);
    assert.ok(promo.modules.includes('campaigns'));
  } finally {
    server.close();
  }
});
