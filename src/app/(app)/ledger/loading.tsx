import { Skeleton } from '@/components/skeleton';

/** Ledger while it loads: heading, the party and dates picker, the statement. */
export default function Loading() {
  return <Skeleton parts={['title', 'bar', 'table']} />;
}
