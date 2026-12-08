// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// Time windows evaluated in the SHOP timezone (never server-local), overnight-safe, DST-safe (no fixed offsets).
import type { Weekday, WindowRules, TimeWindow } from './types';

export interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  weekday: Weekday; // ISO 1..7
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
const WD: Record<string, Weekday> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

function fmt(tz: string): Intl.DateTimeFormat {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      weekday: 'short',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
    fmtCache.set(tz, f);
  }
  return f;
}

export function isValidTimeZone(tz: string): boolean {
  try {
    fmt(tz);
    return true;
  } catch {
    return false;
  }
}

export function localParts(date: Date | number, tz: string): LocalParts {
  const d = typeof date === 'number' ? new Date(date) : date;
  const o: Record<string, string> = {};
  for (const p of fmt(tz).formatToParts(d)) o[p.type] = p.value;
  return {
    year: Number(o.year),
    month: Number(o.month),
    day: Number(o.day),
    hour: Number(o.hour) % 24,
    minute: Number(o.minute),
    weekday: WD[o.weekday as string] as Weekday,
  };
}

/** Convert a wall-clock time in `tz` to a UTC instant (iterative correction; handles DST). */
export function zonedToDate(y: number, mo: number, d: number, h: number, mi: number, tz: string): Date {
  const want = Date.UTC(y, mo - 1, d, h, mi);
  let t = want;
  for (let i = 0; i < 3; i++) {
    const p = localParts(t, tz);
    const got = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    const diff = want - got;
    if (diff === 0) break;
    t += diff;
  }
  return new Date(t);
}

export function toMinutes(hhmm: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!m) throw new Error(`bad time "${hhmm}", expected HH:MM`);
  return Number(m[1]) * 60 + Number(m[2]);
}

export function validateRules(rules: WindowRules): string[] {
  const errs: string[] = [];
  if (!isValidTimeZone(rules.tz)) errs.push(`unknown timezone "${rules.tz}"`);
  rules.windows.forEach((w, i) => {
    let s = 0;
    let e = 0;
    try {
      s = toMinutes(w.start);
      e = toMinutes(w.end);
    } catch (err) {
      errs.push(`window ${i}: ${(err as Error).message}`);
      return;
    }
    if (s > 1439) errs.push(`window ${i}: start must be 00:00-23:59`);
    if (e > 1440) errs.push(`window ${i}: end must be <= 24:00`);
    if (s === e) errs.push(`window ${i}: start equals end`);
    if (!w.days.length || w.days.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) errs.push(`window ${i}: days must be ISO weekdays 1-7`);
  });
  return errs;
}

function inWindow(w: TimeWindow, weekday: Weekday, prev: Weekday, t: number): boolean {
  const s = toMinutes(w.start);
  const e = toMinutes(w.end);
  if (s < e) return w.days.includes(weekday) && t >= s && t < e;
  // overnight: belongs to the weekday on which it STARTS
  return (w.days.includes(weekday) && t >= s) || (w.days.includes(prev) && t < e);
}

export function isWithin(now: Date | number, rules: WindowRules): boolean {
  if (rules.windows.length === 0) return true;
  const p = localParts(now, rules.tz);
  const prev = (p.weekday === 1 ? 7 : p.weekday - 1) as Weekday;
  const t = p.hour * 60 + p.minute;
  return rules.windows.some((w) => inWindow(w, p.weekday, prev, t));
}

function addDays(y: number, m: number, d: number, n: number): { y: number; m: number; d: number; wd: Weekday } {
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  const js = dt.getUTCDay(); // 0=Sun
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate(), wd: (js === 0 ? 7 : js) as Weekday };
}

/** Earliest instant strictly after `now` at which some window opens; null if windows are empty. */
export function nextOpening(now: Date | number, rules: WindowRules): Date | null {
  if (rules.windows.length === 0) return null;
  const nowMs = typeof now === 'number' ? now : now.getTime();
  const p = localParts(nowMs, rules.tz);
  let best: number | null = null;
  for (let off = 0; off <= 8; off++) {
    const day = addDays(p.year, p.month, p.day, off);
    for (const w of rules.windows) {
      if (!w.days.includes(day.wd)) continue;
      const s = toMinutes(w.start);
      const at = zonedToDate(day.y, day.m, day.d, Math.floor(s / 60), s % 60, rules.tz).getTime();
      if (at > nowMs && (best === null || at < best)) best = at;
    }
  }
  return best === null ? null : new Date(best);
}

/** "Allowed" window rules from quiet hours (e.g. quiet 21:00-09:00 => allowed 09:00-21:00 every day). */
export function allowedFromQuiet(tz: string, quietStart: string, quietEnd: string): WindowRules {
  return { tz, windows: [{ days: [1, 2, 3, 4, 5, 6, 7], start: quietEnd, end: quietStart }] };
}

/** Earliest instant >= now at which sending is allowed. */
export function nextAllowedSend(now: Date | number, allowed: WindowRules): Date {
  const d = typeof now === 'number' ? new Date(now) : now;
  if (isWithin(d, allowed)) return d;
  return nextOpening(d, allowed) ?? d;
}

export function windowFromRange(startHHMM: string, endHHMM: string, days: Weekday[] = [1, 2, 3, 4, 5, 6, 7]): TimeWindow {
  return { days, start: startHHMM, end: endHHMM === '00:00' ? '24:00' : endHHMM };
}

/** Human text for messages: "18:00-22:00" or "Mon,Tue 18:00-22:00". */
export function describeWindows(rules: WindowRules, opts: { allDays?: string; dayNames?: string[] } = {}): string {
  if (rules.windows.length === 0) return opts.allDays ?? '24h';
  const names = opts.dayNames ?? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  return rules.windows
    .map((w) => {
      const all = w.days.length === 7;
      const days = all ? '' : w.days.map((d) => names[d - 1]).join(',') + ' ';
      return `${days}${w.start}-${w.end === '24:00' ? '00:00' : w.end}`;
    })
    .join(' | ');
}
