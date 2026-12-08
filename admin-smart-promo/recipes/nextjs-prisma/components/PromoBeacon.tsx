// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// Put <PromoBeacon /> once in your root layout. Sends one tiny beacon per page view (no cookies, no storage).
'use client';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';

export default function PromoBeacon() {
  const path = usePathname();
  useEffect(() => {
    if (!path || path.startsWith('/admin')) return;
    const body = JSON.stringify({ path, referrer: document.referrer || undefined });
    navigator.sendBeacon?.('/api/promo/v', new Blob([body], { type: 'application/json' })) ?? fetch('/api/promo/v', { method: 'POST', body, keepalive: true, headers: { 'content-type': 'application/json' } });
  }, [path]);
  return null;
}
