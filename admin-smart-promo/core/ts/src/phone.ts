// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// Minimal phone normalisation. Iran is built in; for other countries use libphonenumber in the host project.

const FA = '۰۱۲۳۴۵۶۷۸۹';
const AR = '٠١٢٣٤٥٦٧٨٩';

export function toAsciiDigits(s: string): string {
  return s.replace(/[۰-۹٠-٩]/g, (c) => {
    const i = FA.indexOf(c);
    return String(i >= 0 ? i : AR.indexOf(c));
  });
}

/** Iranian MOBILE numbers only. Returns E.164 (+989xxxxxxxxx) or null (landlines are rejected on purpose). */
export function normaliseIranMobile(input: string): string | null {
  let s = toAsciiDigits(input).replace(/[\s\-().]/g, '');
  if (s.startsWith('+')) s = s.slice(1);
  if (s.startsWith('0098')) s = s.slice(4);
  else if (s.startsWith('98')) s = s.slice(2);
  else if (s.startsWith('0')) s = s.slice(1);
  return /^9\d{9}$/.test(s) ? `+98${s}` : null;
}

export function maskPhone(e164: string): string {
  const d = e164.startsWith('+98') ? `0${e164.slice(3)}` : e164.replace(/^\+/, '');
  if (d.length < 8) return '***';
  return `${d.slice(0, 4)}***${d.slice(-4)}`;
}

/** "+989123456789" -> "09123456789" (what most Iranian gateways expect). */
export function toLocalIran(e164: string): string {
  return e164.startsWith('+98') ? `0${e164.slice(3)}` : e164;
}
