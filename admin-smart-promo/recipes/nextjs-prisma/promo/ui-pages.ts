// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// Aggregates the page specs of the modules you enabled. Delete the imports of modules you do not use.
import analytics from './ui-specs/analytics.json';
import automations from './ui-specs/automations.json';
import campaigns from './ui-specs/campaigns.json';
import consent from './ui-specs/consent.json';
import simulator from './ui-specs/simulator.json';
import sms from './ui-specs/sms.json';
import type { PageSpec } from './ui/PromoAdmin';

type Spec = { path: string; permission: string } & PageSpec;
export const PAGES = [analytics, automations, campaigns, consent, simulator, sms].flatMap((m) => m.pages as unknown as Spec[]);

/** "/admin/promo/campaigns/abc" -> { spec, vars: { id: 'abc' } } */
export function match(pathname: string): { spec: Spec; vars: Record<string, string> } | null {
  for (const spec of PAGES) {
    const names: string[] = [];
    const re = new RegExp('^' + spec.path.replace(/\{(\w+)\}/g, (_, n) => (names.push(n), '([^/]+)')) + '/?$');
    const m = re.exec(pathname);
    if (m) return { spec, vars: Object.fromEntries(names.map((n, i) => [n, decodeURIComponent(m[i + 1] as string)])) };
  }
  return null;
}
