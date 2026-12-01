import { Skeleton } from '@/components/skeleton';

/** Daily report while it loads: heading, site and day picker, the day's totals, a part. */
export default function Loading() {
  return <Skeleton parts={['title', 'line', 'bar', 'cards', 'table']} />;
}
