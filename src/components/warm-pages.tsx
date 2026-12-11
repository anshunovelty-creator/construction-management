'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';

type Kind = NonNullable<Parameters<ReturnType<typeof useRouter>['prefetch']>[1]>['kind'];

/**
 * The pages used every day, loaded in full in the background a second after any page opens (owner decision 2026-12-11,
 * on Vercel Pro; replaces 2026-12-03's hover-only loading for these few), so a tap on them opens at once. They are kept
 * 5 minutes (`staleTimes`), held in memory only, never stored on the phone. Skipped while the tab is hidden or the
 * phone asks to save data; loaded again on the next page change or when the tab comes back (a fresh one is not refetched).
 */
export function WarmPages({ hrefs }: { hrefs: string[] }) {
  const router = useRouter();
  const path = usePathname();
  const list = hrefs.join(' ');
  useEffect(() => {
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    if (saveData) return;
    const warm = () => {
      if (document.hidden) return;
      for (const href of list.split(' ')) if (href !== path) router.prefetch(href, { kind: 'full' as Kind });
    };
    const timer = setTimeout(warm, 1000);
    const onShow = () => { if (!document.hidden) warm(); };
    document.addEventListener('visibilitychange', onShow);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', onShow); };
  }, [list, path, router]);
  return null;
}
