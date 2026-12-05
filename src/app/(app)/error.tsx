'use client';

import { Crash } from '@/components/crash';

export default function PageError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return <Crash {...props} />;
}
