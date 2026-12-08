// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// Generic, dependency-free renderer for modules/*/ui.json page specs. Inline styles + CSS variables only, so it fits any design
// system (override --promo-* variables). RTL is automatic for lang="fa". The host passes `api` (a fetch wrapper to /api/promo).
'use client';
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';

export type L10n = { en: string; fa: string };
export type Api = (call: string, body?: unknown) => Promise<any>; // call = "GET /campaigns/{id}"

type Field = { name: string; type: 'text' | 'number' | 'select' | 'checkbox' | 'json'; label: L10n; required?: boolean; options?: string[]; default?: unknown };
export type Block =
  | { type: 'stats'; source: string; title?: L10n; items: Array<{ label: L10n; field: string }> }
  | { type: 'table'; source: string; rows?: string; rowLink?: string; columns: Array<{ field: string; label: L10n; format?: 'datetime' }> }
  | { type: 'heatmap'; source: string; matrix: string; hourly: string; title?: L10n }
  | { type: 'windows'; source: string; field: string; title: L10n; action?: { label: L10n; href: string } }
  | { type: 'form'; title: L10n; load?: string; submit: string; fields: Field[]; resultAsStats?: boolean }
  | { type: 'actions'; actions: Array<{ label: L10n; submit: string; confirm?: L10n; fields?: Field[] }> };
export type PageSpec = { id: string; title: L10n; blocks: Block[] };

const css = {
  card: { border: '1px solid var(--promo-border, #d9dce3)', borderRadius: 12, padding: 16, marginBottom: 16, background: 'var(--promo-bg, transparent)' } as CSSProperties,
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 } as CSSProperties,
  muted: { color: 'var(--promo-muted, #6b7280)', fontSize: 13 } as CSSProperties,
  btn: { padding: '8px 14px', borderRadius: 8, border: '1px solid var(--promo-accent, #0f766e)', background: 'var(--promo-accent, #0f766e)', color: '#fff', cursor: 'pointer', marginInlineEnd: 8 } as CSSProperties,
  input: { padding: 8, borderRadius: 8, border: '1px solid var(--promo-border, #d9dce3)', width: '100%', boxSizing: 'border-box' } as CSSProperties,
};

export const t = (l: L10n | undefined, lang: string) => (l ? (lang === 'fa' ? l.fa : l.en) : '');
export const getPath = (o: any, path: string) => path.split('.').reduce((a, k) => (a == null ? undefined : a[k]), o);
const fill = (s: string, vars: Record<string, unknown>) => s.replace(/\{(\w+)\}/g, (_, k) => encodeURIComponent(String(vars[k] ?? '')));
const fmt = (v: unknown, f?: string) => (f === 'datetime' && typeof v === 'number' ? new Date(v).toLocaleString() : v === null || v === undefined ? '-' : typeof v === 'boolean' ? (v ? '✓' : '✗') : String(v));

// ---------- pure, testable presentation pieces
export function StatsView({ data, items, title, lang }: { data: any; items: Array<{ label: L10n; field: string }>; title?: L10n; lang: string }) {
  return (
    <section style={css.card}>
      {title && <h3 style={{ marginTop: 0 }}>{t(title, lang)}</h3>}
      <div style={css.grid}>
        {items.map((i) => (
          <div key={i.field}>
            <div style={css.muted}>{t(i.label, lang)}</div>
            <div style={{ fontSize: 22, fontWeight: 600 }}>{fmt(getPath(data, i.field))}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

const DAYS_EN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAYS_FA = ['دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه', 'یکشنبه'];

export function HeatmapView({ matrix, hourly, title, lang }: { matrix: number[][]; hourly: number[]; title?: L10n; lang: string }) {
  const max = Math.max(1, ...matrix.flat());
  const hmax = Math.max(1, ...hourly);
  const names = lang === 'fa' ? DAYS_FA : DAYS_EN;
  return (
    <section style={css.card}>
      {title && <h3 style={{ marginTop: 0 }}>{t(title, lang)}</h3>}
      <div style={{ overflowX: 'auto' }} dir="ltr">
        <div style={{ display: 'grid', gridTemplateColumns: `72px repeat(24, minmax(16px, 1fr))`, gap: 2, minWidth: 560 }}>
          <div />
          {Array.from({ length: 24 }, (_, h) => (
            <div key={h} style={{ ...css.muted, fontSize: 10, textAlign: 'center' }}>{h}</div>
          ))}
          {matrix.map((row, d) => (
            <FragmentRow key={d} name={names[d] ?? String(d)} row={row} max={max} />
          ))}
          <div style={css.muted}>Σ</div>
          {hourly.map((v, h) => (
            <div key={h} title={`${h}:00 - ${v}`} style={{ height: 40, display: 'flex', alignItems: 'flex-end' }}>
              <div style={{ width: '100%', height: `${(v / hmax) * 100}%`, background: 'var(--promo-accent, #0f766e)', borderRadius: 2 }} />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
function FragmentRow({ name, row, max }: { name: string; row: number[]; max: number }) {
  return (
    <>
      <div style={{ ...css.muted, fontSize: 12 }}>{name}</div>
      {row.map((v, h) => (
        <div key={h} title={`${name} ${h}:00 - ${v}`} style={{ height: 22, borderRadius: 3, background: 'var(--promo-accent, #0f766e)', opacity: v === 0 ? 0.06 : 0.15 + 0.85 * (v / max) }} />
      ))}
    </>
  );
}

export function WindowsView({ items, title, action, lang }: { items: Array<{ start: string; end: string; visits: number; sharePercent: number }>; title: L10n; action?: { label: L10n; href: string }; lang: string }) {
  return (
    <section style={css.card}>
      <h3 style={{ marginTop: 0 }}>{t(title, lang)}</h3>
      {items.map((w) => (
        <div key={w.start} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0' }}>
          <span dir="ltr"><b>{w.start}-{w.end}</b> <span style={css.muted}>· {w.sharePercent}% ({w.visits})</span></span>
          {action && <a href={fill(action.href, w)}>{t(action.label, lang)}</a>}
        </div>
      ))}
    </section>
  );
}

export function TableView({ rows, columns, rowLink, lang }: { rows: any[]; columns: Array<{ field: string; label: L10n; format?: 'datetime' }>; rowLink?: string; lang: string }) {
  return (
    <section style={{ ...css.card, overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr>{columns.map((c) => <th key={c.field} style={{ textAlign: 'start', padding: 6 }}>{t(c.label, lang)}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.id ?? i} style={{ borderTop: '1px solid var(--promo-border, #d9dce3)' }}>
              {columns.map((c, ci) => {
                const cell = fmt(getPath(r, c.field), c.format);
                return <td key={c.field} style={{ padding: 6 }}>{ci === 0 && rowLink && r.id ? <a href={fill(rowLink, r)}>{cell}</a> : cell}</td>;
              })}
            </tr>
          ))}
          {rows.length === 0 && <tr><td style={{ padding: 6 }} colSpan={columns.length}>—</td></tr>}
        </tbody>
      </table>
    </section>
  );
}

// ---------- containers (data loading / forms)
function useLoad(api: Api, call: string | undefined, vars: Record<string, unknown>) {
  const [state, setState] = useState<{ data?: any; error?: string }>({});
  useEffect(() => {
    if (!call) return;
    let live = true;
    api(fill(call, vars)).then((d) => live && setState({ data: d })).catch((e) => live && setState({ error: String(e?.message ?? e) }));
    return () => { live = false; };
  }, [call, JSON.stringify(vars)]); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}

function Loading({ error }: { error?: string }): ReactNode {
  return <section style={css.card}><span style={css.muted}>{error ? `⚠ ${error}` : '…'}</span></section>;
}

function setDeep(o: any, path: string, v: unknown) {
  const ks = path.split('.');
  ks.slice(0, -1).reduce((a, k) => (a[k] ??= {}), o)[ks[ks.length - 1] as string] = v;
}

function FieldsForm({ fields, onSubmit, submitLabel, initial, lang }: { fields: Field[]; onSubmit: (body: any) => Promise<any>; submitLabel: string; initial?: any; lang: string }) {
  const [values, setValues] = useState<Record<string, any>>(() => Object.fromEntries(fields.map((f) => [f.name, initial?.[f.name] ?? (f.type === 'json' ? JSON.stringify(f.default ?? {}, null, 2) : f.default ?? '')])));
  useEffect(() => { if (initial) setValues((v) => ({ ...v, ...Object.fromEntries(fields.filter((f) => initial[f.name] !== undefined).map((f) => [f.name, f.type === 'json' ? JSON.stringify(initial[f.name], null, 2) : initial[f.name]])) })); }, [initial]); // eslint-disable-line react-hooks/exhaustive-deps
  const [result, setResult] = useState<{ ok: boolean; data: any } | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      const body: any = {};
      for (const f of fields) {
        const raw = values[f.name];
        if (raw === '' || raw === undefined) continue;
        setDeep(body, f.name, f.type === 'number' ? Number(raw) : f.type === 'json' ? JSON.parse(raw) : f.type === 'checkbox' ? Boolean(raw) : raw);
      }
      setResult({ ok: true, data: await onSubmit(body) });
    } catch (e: any) {
      setResult({ ok: false, data: e?.message ?? String(e) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      {fields.map((f) => (
        <label key={f.name} style={{ display: 'block', marginBottom: 10 }}>
          <span style={css.muted}>{t(f.label, lang)}{f.required ? ' *' : ''}</span>
          {f.type === 'json' ? (
            <textarea style={{ ...css.input, minHeight: 140, fontFamily: 'monospace' }} dir="ltr" value={values[f.name]} onChange={(e) => setValues({ ...values, [f.name]: e.target.value })} />
          ) : f.type === 'select' ? (
            <select style={css.input} value={values[f.name]} onChange={(e) => setValues({ ...values, [f.name]: e.target.value })}>
              <option value="" />
              {f.options?.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          ) : (
            <input style={css.input} type={f.type === 'number' ? 'number' : f.type === 'checkbox' ? 'checkbox' : 'text'} step="any" value={f.type === 'checkbox' ? undefined : values[f.name]} checked={f.type === 'checkbox' ? Boolean(values[f.name]) : undefined} onChange={(e) => setValues({ ...values, [f.name]: f.type === 'checkbox' ? e.target.checked : e.target.value })} />
          )}
        </label>
      ))}
      <button style={css.btn} disabled={busy} onClick={submit}>{submitLabel}</button>
      {result && <pre dir="ltr" style={{ marginTop: 12, padding: 10, borderRadius: 8, background: result.ok ? 'rgba(15,118,110,.08)' : 'rgba(220,38,38,.08)', whiteSpace: 'pre-wrap' }}>{typeof result.data === 'string' ? result.data : JSON.stringify(result.data, null, 2)}</pre>}
    </div>
  );
}

export function BlockView({ block, api, vars, lang }: { block: Block; api: Api; vars: Record<string, unknown>; lang: string }) {
  const source = 'source' in block ? block.source : block.type === 'form' ? block.load : undefined;
  const { data, error } = useLoad(api, source, vars);
  if (block.type === 'actions') {
    return (
      <section style={css.card}>
        {block.actions.map((a) => (
          <details key={a.submit} style={{ marginBottom: 8 }}>
            <summary style={{ cursor: 'pointer' }}>{t(a.label, lang)}</summary>
            <FieldsForm fields={a.fields ?? []} lang={lang} submitLabel={t(a.label, lang)} onSubmit={async (b) => { if (a.confirm && !window.confirm(t(a.confirm, lang))) throw new Error('cancelled'); return api(fill(a.submit, vars), b); }} />
          </details>
        ))}
      </section>
    );
  }
  if (block.type === 'form') {
    if (block.load && !data) return <Loading error={error} />;
    return (
      <section style={css.card}>
        <h3 style={{ marginTop: 0 }}>{t(block.title, lang)}</h3>
        <FieldsForm fields={block.fields} initial={data} lang={lang} submitLabel={lang === 'fa' ? 'ثبت' : 'Submit'} onSubmit={(b) => api(fill(block.submit, vars), b)} />
      </section>
    );
  }
  if (!data) return <Loading error={error} />;
  switch (block.type) {
    case 'stats': return <StatsView data={data} items={block.items} {...(block.title ? { title: block.title } : {})} lang={lang} />;
    case 'heatmap': return <HeatmapView matrix={getPath(data, block.matrix)} hourly={getPath(data, block.hourly)} {...(block.title ? { title: block.title } : {})} lang={lang} />;
    case 'windows': return <WindowsView items={getPath(data, block.field) ?? []} title={block.title} {...(block.action ? { action: block.action } : {})} lang={lang} />;
    case 'table': return <TableView rows={block.rows ? getPath(data, block.rows) : data} columns={block.columns} {...(block.rowLink ? { rowLink: block.rowLink } : {})} lang={lang} />;
  }
}

/** Render one page of a module's ui.json. `vars` fills {id}-style placeholders (e.g. { id: campaignId }). */
export function PromoPage({ spec, api, vars = {}, lang = 'en' }: { spec: PageSpec; api: Api; vars?: Record<string, unknown>; lang?: string }) {
  return (
    <div dir={lang === 'fa' ? 'rtl' : 'ltr'} lang={lang}>
      <h2>{t(spec.title, lang)}</h2>
      {spec.blocks.map((b, i) => <BlockView key={i} block={b} api={api} vars={vars} lang={lang} />)}
    </div>
  );
}

/** Browser helper: `const api = makeApi('/api/promo')`. Throws the server's error message on non-2xx. */
export function makeApi(base: string): Api {
  return async (call, body) => {
    const [method, path] = call.split(' ') as [string, string];
    const res = await fetch(`${base}${path}`, { method, headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
    const json = res.status === 204 ? null : await res.json().catch(() => null);
    if (!res.ok) throw new Error(json?.error?.message ?? `HTTP ${res.status}`);
    return json;
  };
}
