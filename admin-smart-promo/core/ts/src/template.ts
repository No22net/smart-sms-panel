// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// Message templates: {name} {code} {offer} {window} {expiry} {link} {shop} {optout}
export const PLACEHOLDERS = ['name', 'code', 'offer', 'window', 'expiry', 'link', 'shop', 'optout'] as const;
export type Placeholder = (typeof PLACEHOLDERS)[number];

export function unknownPlaceholders(tpl: string): string[] {
  return [...tpl.matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1] as string).filter((k) => !(PLACEHOLDERS as readonly string[]).includes(k));
}

export function render(tpl: string, vars: Partial<Record<Placeholder, string>>): string {
  const bad = unknownPlaceholders(tpl);
  if (bad.length) throw new Error(`unknown placeholder(s): ${bad.map((b) => `{${b}}`).join(', ')}`);
  return tpl.replace(/\{([a-z_]+)\}/g, (_, k: Placeholder) => vars[k] ?? '').replace(/[ \t]{2,}/g, ' ').trim();
}

/** Compliance: every promotional message must carry the opt-out instruction. */
export function ensureOptOut(text: string, optOutText: string): string {
  return text.includes(optOutText) ? text : `${text} ${optOutText}`.trim();
}
