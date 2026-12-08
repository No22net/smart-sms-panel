import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { HeatmapView, StatsView, TableView, WindowsView, getPath, makeApi, PromoPage } from '../promo/ui/PromoAdmin';
import { match, PAGES } from '../promo/ui-pages';

const L = (en: string, fa: string) => ({ en, fa });

test('heatmap renders 7x24 cells + hourly bars and is bidi-safe', () => {
  const matrix = Array.from({ length: 7 }, (_, d) => Array.from({ length: 24 }, (_, h) => (d === 4 && h === 19 ? 50 : 1)));
  const html = renderToStaticMarkup(<HeatmapView matrix={matrix} hourly={new Array(24).fill(3)} title={L('Heat', 'نقشه')} lang="fa" />);
  assert.equal((html.match(/title="[^"]*:00 - /g) ?? []).length, 7 * 24 + 24);
  assert.match(html, /جمعه/);
  assert.match(html, /opacity:1\b/); // the peak cell is fully opaque
});

test('stats, windows and table views', () => {
  assert.match(renderToStaticMarkup(<StatsView data={{ a: { b: 7 }, ok: true }} items={[{ label: L('B', 'ب'), field: 'a.b' }, { label: L('OK', 'خوب'), field: 'ok' }]} lang="en" />), /7.*✓/s);
  const w = renderToStaticMarkup(<WindowsView items={[{ start: '19:00', end: '21:00', visits: 372, sharePercent: 11.7 }]} title={L('Peak', 'شلوغ')} action={{ label: L('Use', 'استفاده'), href: '/c/new?window={start}-{end}' }} lang="en" />);
  assert.match(w, /19:00-21:00/);
  assert.match(w, /href="\/c\/new\?window=19%3A00-21%3A00"/);
  const t = renderToStaticMarkup(<TableView rows={[{ id: 'x1', name: 'Eid', createdAt: 0 }]} columns={[{ field: 'name', label: L('N', 'ن') }]} rowLink="/c/{id}" lang="en" />);
  assert.match(t, /href="\/c\/x1"/);
  assert.match(renderToStaticMarkup(<TableView rows={[]} columns={[{ field: 'name', label: L('N', 'ن') }]} lang="en" />), /—/);
  assert.equal(getPath({ a: { b: [1] } }, 'a.b.0'), 1);
});

test('page specs: every module page parses, paths resolve, titles are bilingual', () => {
  assert.ok(PAGES.length >= 8);
  for (const p of PAGES) {
    assert.ok(p.title.en && p.title.fa, p.id);
    assert.ok(p.blocks.length > 0, p.id);
  }
  assert.equal(match('/admin/promo/campaigns')?.spec.id, 'campaigns');
  assert.equal(match('/admin/promo/campaigns/new')?.spec.id, 'campaign-new');
  const d = match('/admin/promo/campaigns/abc-123');
  assert.equal(d?.spec.id, 'campaign-detail');
  assert.deepEqual(d?.vars, { id: 'abc-123' });
  assert.equal(match('/admin/promo/nope'), null);
});

test('PromoPage renders a page shell with RTL for fa', () => {
  const page = PAGES.find((p) => p.id === 'analytics')!;
  const html = renderToStaticMarkup(<PromoPage spec={page} api={async () => ({})} lang="fa" />);
  assert.match(html, /dir="rtl"/);
  assert.match(html, /ساعات بازدید/);
});

test('makeApi: sends JSON, throws the server message', async () => {
  const calls: any[] = [];
  (globalThis as any).fetch = async (url: string, init: any) => { calls.push({ url, init }); return { ok: calls.length === 1, status: calls.length === 1 ? 200 : 400, json: async () => (calls.length === 1 ? { a: 1 } : { error: { message: 'bad thing' } }) }; };
  const api = makeApi('/api/promo');
  assert.deepEqual(await api('POST /campaigns', { x: 1 }), { a: 1 });
  assert.equal(calls[0].url, '/api/promo/campaigns');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.body, '{"x":1}');
  await assert.rejects(api('GET /x'), /bad thing/);
});
