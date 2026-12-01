import type { MetadataRoute } from 'next';

/** Lets phones install the app ("Add to Home screen"): its own icon, full screen, opening on Home (2026-12-01). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Construction Ledger',
    short_name: 'Ledger',
    start_url: '/overview',
    scope: '/',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#ffffff',
    icons: [
      { src: '/icon/192', sizes: '192x192', type: 'image/png' },
      { src: '/icon/512', sizes: '512x512', type: 'image/png' },
      { src: '/icon/512', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
