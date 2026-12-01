import { Skeleton } from '@/components/skeleton';

/** Bankbook while it loads: heading, Pay/Receive and money buttons, totals, accounts. */
export default function Loading() {
  return <Skeleton parts={['title', 'line', 'buttons', 'cards', 'table']} />;
}
