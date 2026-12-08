// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// Peak / quiet visit windows. Mirrors scripts/peak_hours.py (same vectors). Weekday index here is Mon=0 ... Sun=6.
import { localParts } from './windows';

export interface VisitPoint {
  at: number; // epoch ms
  count?: number; // visits in this point (bucket roll-ups); default 1
}

export interface WindowScore {
  start: string;
  end: string;
  visits: number;
  sharePercent: number;
}

export interface Profile {
  tz: string;
  daysConsidered: number;
  visits: number;
  distinctDays: number;
  confidence: 'high' | 'low';
  matrix: number[][]; // [weekday Mon=0][hour]
  hourly: number[];
  fine: Record<string, number>; // "HH:MM" -> visits at bucketMinutes granularity
  peakWindows: WindowScore[];
  quietWindows: WindowScore[];
  bestWindowPerWeekday: Record<string, WindowScore | null>;
}

const pad = (n: number) => String(n).padStart(2, '0');

export function pickWindows(profile: number[], w: number, top: number, max = true): WindowScore[] {
  const scored: Array<[number, number]> = [];
  for (let h = 0; h < 24; h++) {
    let s = 0;
    for (let i = 0; i < w; i++) s += profile[(h + i) % 24] as number;
    scored.push([s, h]);
  }
  scored.sort((a, b) => (max ? b[0] - a[0] : a[0] - b[0]) || a[1] - b[1]);
  const total = profile.reduce((a, b) => a + b, 0) || 1;
  const used = new Set<number>();
  const out: WindowScore[] = [];
  for (const [score, h] of scored) {
    const hrs = Array.from({ length: w }, (_, i) => (h + i) % 24);
    if (hrs.some((x) => used.has(x))) continue;
    hrs.forEach((x) => used.add(x));
    out.push({ start: `${pad(h)}:00`, end: `${pad((h + w) % 24)}:00`, visits: score, sharePercent: Math.round((1000 * score) / total) / 10 });
    if (out.length === top) break;
  }
  return out;
}

export function buildProfile(
  points: VisitPoint[],
  opts: { tz: string; days?: number; windowHours?: number; top?: number; bucketMinutes?: 5 | 10 | 15 | 20 | 30 | 60 },
): Profile {
  const days = opts.days ?? 28;
  const w = opts.windowHours ?? 2;
  const top = opts.top ?? 3;
  const bm = opts.bucketMinutes ?? 15;
  const newest = points.reduce((m, p) => Math.max(m, p.at), 0);
  const cutoff = newest - days * 86400000;
  const matrix = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  const fine = new Map<string, number>();
  const seen = new Set<string>();
  let n = 0;
  for (const p of points) {
    if (p.at < cutoff) continue;
    const c = p.count ?? 1;
    const l = localParts(p.at, opts.tz);
    const wd = l.weekday - 1;
    (matrix[wd] as number[])[l.hour] = ((matrix[wd] as number[])[l.hour] as number) + c;
    const key = `${pad(l.hour)}:${pad(Math.floor(l.minute / bm) * bm)}`;
    fine.set(key, (fine.get(key) ?? 0) + c);
    seen.add(`${l.year}-${l.month}-${l.day}`);
    n += c;
  }
  const hourly = Array.from({ length: 24 }, (_, h) => matrix.reduce((s, row) => s + (row[h] as number), 0));
  const best: Record<string, WindowScore | null> = {};
  matrix.forEach((row, dow) => {
    const total = row.reduce((a, b) => a + b, 0);
    best[String(dow)] = total ? (pickWindows(row, w, 1)[0] ?? null) : null;
  });
  return {
    tz: opts.tz,
    daysConsidered: days,
    visits: n,
    distinctDays: seen.size,
    confidence: n >= 200 && seen.size >= 14 ? 'high' : 'low',
    matrix,
    hourly,
    fine: Object.fromEntries([...fine.entries()].sort(([a], [b]) => a.localeCompare(b))),
    peakWindows: pickWindows(hourly, w, top, true),
    quietWindows: pickWindows(hourly, w, top, false),
    bestWindowPerWeekday: best,
  };
}
