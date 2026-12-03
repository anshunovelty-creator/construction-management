'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';

type Kind = NonNullable<Parameters<ReturnType<typeof useRouter>['prefetch']>[1]>['kind'];

/**
 * A link whose page is fetched when the pointer or a finger reaches it, not as soon as it is on screen:
 * a day book of 200 rows (or a menu of 30 pages on every page view) would otherwise send that many requests.
 * `full` fetches the whole page with its data, not just its placeholder, so a click opens it at once.
 */
export function ListLink({ full = false, ...props }: React.ComponentProps<typeof Link> & { full?: boolean }) {
  const router = useRouter();
  const warm = () => router.prefetch(String(props.href), full ? { kind: 'full' as Kind } : undefined);
  return <Link {...props} prefetch={false} onMouseEnter={warm} onTouchStart={warm} />;
}
