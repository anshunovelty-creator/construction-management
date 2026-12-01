import { Skeleton } from '@/components/skeleton';

/** Clients while it loads: heading, totals, search, the list. */
export default function Loading() {
  return <Skeleton parts={['title', 'line', 'cards', 'bar', 'table']} />;
}
