'use client';

import { useEffect } from 'react';

/** Starts the service worker (public/sw.js) in the live app only: in development it would keep old code. */
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  }, []);
  return null;
}
