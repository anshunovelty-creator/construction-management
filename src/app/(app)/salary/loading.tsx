import { Skeleton } from '@/components/skeleton';

/** Salary while it loads: heading, tabs, month picker, totals, the sheet. */
export default function Loading() {
  return <Skeleton parts={['title', 'tabs', 'bar', 'cards', 'table']} />;
}
