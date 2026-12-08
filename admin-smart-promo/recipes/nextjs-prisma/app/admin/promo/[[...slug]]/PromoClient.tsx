// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
'use client';
import { useMemo } from 'react';
import { makeApi, PromoPage, type PageSpec } from '@/promo/ui/PromoAdmin';

export default function PromoClient({ spec, vars, lang }: { spec: PageSpec; vars: Record<string, string>; lang: string }) {
  const api = useMemo(() => makeApi('/api/promo'), []);
  return <PromoPage spec={spec} api={api} vars={vars} lang={lang} />;
}
