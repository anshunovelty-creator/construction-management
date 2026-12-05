'use client';

import { Crash } from '@/components/crash';
import './globals.css';

/** When even the app's frame crashes: a page of its own, as the root layout is gone. */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  return (
    <html lang="en">
      <body><Crash error={error} /></body>
    </html>
  );
}
