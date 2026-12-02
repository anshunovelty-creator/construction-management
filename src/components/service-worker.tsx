'use client';

import { useEffect } from 'react';

/**
 * Starts the service worker (public/sw.js) in the live app only. In development it would serve old code, so one left
 * behind on the same address (from a built copy run there) is removed with the files it kept.
 */
export function ServiceWorker() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    if (process.env.NODE_ENV === 'production') {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
      return;
    }
    navigator.serviceWorker.getRegistrations().then(async (all) => {
      if (!all.length) return;
      await Promise.all(all.map((r) => r.unregister()));
      for (const key of await caches.keys()) await caches.delete(key);
      location.reload();
    }).catch(() => {});
  }, []);
  return null;
}
