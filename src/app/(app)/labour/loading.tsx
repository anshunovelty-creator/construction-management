import { Skeleton } from '@/components/skeleton';

/** Labour payment while it loads: heading, tabs, the list or sheet. */
export default function Loading() {
  return <Skeleton parts={['title', 'tabs', 'bar', 'table']} />;
}
