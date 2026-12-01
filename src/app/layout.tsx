import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import { SpeedInsights } from '@vercel/speed-insights/next';
import { ServiceWorker } from '@/components/service-worker';
import { NextIntlClientProvider } from 'next-intl';
import './globals.css';

// Served from our own site at build time: no wait on Google before the page can be drawn.
const inter = Inter({ subsets: ['latin'], axes: ['opsz'], display: 'swap', variable: '--font-inter' });

export const metadata: Metadata = { title: 'Construction Ledger' };
export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#151821' },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <body>
        <NextIntlClientProvider>{children}</NextIntlClientProvider>
        {/* How fast pages really load on people's own phones, page by page (Vercel → Speed Insights). */}
        <SpeedInsights />
        <ServiceWorker />
      </body>
    </html>
  );
}
