import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

// The dev server is also opened as 127.0.0.1; without this Next blocks its scripts there and no button works.
const nextConfig: NextConfig = {
  allowedDevOrigins: ['127.0.0.1'],
  // React Compiler (2026-12-01): React skips redrawing what did not change, so typing in big sheets stays smooth on cheap phones.
  reactCompiler: true,
  // Going back to a page seen in the last 5 minutes is instant (2026-12-01, was 30 seconds). It stays right: every save
  // refreshes it (revalidatePath), someone else's save refreshes it live (LiveRefresh), and signing in or out or
  // switching firm clears it.
  experimental: { staleTimes: { dynamic: 300, static: 300 } },
  // The service worker must never be kept by the browser, so a new release reaches every phone at once.
  async headers() {
    return [{ source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' }, { key: 'Service-Worker-Allowed', value: '/' }] }];
  },
};

// Uses src/i18n/request.ts.
export default createNextIntlPlugin()(nextConfig);
