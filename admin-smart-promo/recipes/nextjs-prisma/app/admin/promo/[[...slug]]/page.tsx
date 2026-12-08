// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// ADAPT: wrap in your admin layout / auth guard. The API routes enforce permissions again server-side.
import { notFound } from 'next/navigation';
import PromoClient from './PromoClient';
import { match, PAGES } from '@/promo/ui-pages';

export default async function Page({ params }: { params: Promise<{ slug?: string[] }> }) {
  const { slug = [] } = await params;
  const pathname = '/admin/promo' + (slug.length ? '/' + slug.join('/') : '');
  const hit = pathname === '/admin/promo' ? { spec: PAGES[0]!, vars: {} } : match(pathname);
  if (!hit) notFound();
  return <PromoClient spec={hit.spec} vars={hit.vars} lang="fa" /* ADAPT: "en" or "fa" */ />;
}
