'use client';

import Link from 'next/link';
import { ListLink } from './list-link';
import { usePathname } from 'next/navigation';

/** A navigation link that marks itself as the current page. Unless `exact`, `section`'s sub-pages count too. */
export function NavLink({
  href,
  section = href,
  exact = false,
  className = 'nav-link',
  children,
}: {
  href: string;
  section?: string;
  exact?: boolean;
  /** `tab-item` for the phone's bottom tab bar. */
  className?: string;
  children: React.ReactNode;
}) {
  const path = usePathname();
  const current = path === href || path === section || (!exact && path.startsWith(`${section}/`));
  const props = { href, className, 'aria-current': current ? ('page' as const) : undefined, children };
  // The everyday pages are also loaded a second after any page opens, on a laptop too (WarmPages, owner decision 2026-12-11).
  // Owner decision 2026-12-03: the phone's bottom tabs (4–5 pages, hidden on a laptop so never fetched there)
  // are loaded in full ahead of time, so a tap opens them at once. The rest of the menu (~30 pages) is loaded
  // in full only when the pointer or a finger reaches it: ahead of time it was ~30 server renders per page view.
  return className === 'tab-item' ? <Link prefetch {...props} /> : <ListLink full {...props} />;
}
