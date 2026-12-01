import { Skeleton } from '@/components/skeleton';

/** Home while it loads: welcome, totals, the sites table. */
export default function Loading() {
  return <Skeleton parts={['title', 'line', 'cards', 'table']} />;
}
