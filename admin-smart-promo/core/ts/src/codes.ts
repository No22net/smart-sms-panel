// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// Unique coupon codes: CSPRNG body from a 32-char unambiguous alphabet + 1 Luhn-mod-32 check char.
// The check char only catches typos. Security comes from binding the code to a customer + rate limiting.

export const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const N = ALPHABET.length; // 32

export function checkChar(body: string): string {
  let factor = 2;
  let total = 0;
  for (let i = body.length - 1; i >= 0; i--) {
    const idx = ALPHABET.indexOf(body[i] as string);
    if (idx < 0) throw new Error(`invalid character in code body: ${body[i]}`);
    const add = factor * idx;
    factor = factor === 2 ? 1 : 2;
    total += Math.floor(add / N) + (add % N);
  }
  return ALPHABET[(N - (total % N)) % N] as string;
}

/** Uppercase, drop spaces and hyphens, optionally strip the shop prefix. */
export function normalise(code: string, prefix = ''): string {
  const c = code.toUpperCase().replace(/\s+/g, '').replace(/-/g, '');
  const p = prefix.toUpperCase().replace(/-/g, '');
  return p && c.startsWith(p) ? c.slice(p.length) : c;
}

export function format(raw: string, prefix = ''): string {
  const groups: string[] = [];
  for (let i = 0; i < raw.length; i += 4) groups.push(raw.slice(i, i + 4));
  return [...(prefix ? [prefix.toUpperCase()] : []), ...groups].join('-');
}

export function verify(code: string, prefix = ''): boolean {
  const raw = normalise(code, prefix);
  if (raw.length < 2) return false;
  for (const ch of raw) if (!ALPHABET.includes(ch)) return false;
  return checkChar(raw.slice(0, -1)) === raw.slice(-1);
}

export type RandomBytes = (n: number) => Uint8Array;

const defaultRandom: RandomBytes = (n) => {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (!c?.getRandomValues) throw new Error('No CSPRNG available (globalThis.crypto.getRandomValues)');
  return c.getRandomValues(new Uint8Array(n));
};

/** 256 % 32 === 0, so taking the low 5 bits of a random byte is unbiased. */
export function generateRaw(length = 8, random: RandomBytes = defaultRandom): string {
  if (length < 6) throw new Error('length must be >= 6');
  const bytes = random(length);
  let body = '';
  for (let i = 0; i < length; i++) body += ALPHABET[(bytes[i] as number) & 31];
  return body + checkChar(body);
}

/** Generate `count` distinct display codes. The database unique index remains the final guard. */
export function generateMany(count: number, opts: { length?: number; prefix?: string; random?: RandomBytes } = {}): string[] {
  const seen = new Set<string>();
  while (seen.size < count) seen.add(generateRaw(opts.length ?? 8, opts.random));
  return [...seen].map((raw) => format(raw, opts.prefix ?? ''));
}
