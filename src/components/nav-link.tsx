'use client';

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
  return (
    // A menu page is loaded in full when the pointer or a finger reaches it (not ahead of time: that was
    // ~30 server renders on every page view, owner decision 2026-12-03), so a click still opens it at once.
    <ListLink href={href} full className={className} aria-current={current ? 'page' : undefined}>
      {children}
    </ListLink>
  );
}
