import { getTranslations } from 'next-intl/server';
import { NavLink } from '@/components/nav-link';
import { requireProfile } from '@/lib/auth';
import { MASTERS, mayView } from '@/lib/masters/registry';
import { CollapsiblePageHeader } from '@/components/collapsible-page-header';

export default async function MastersLayout({ children }: { children: React.ReactNode }) {
  const [t, profile] = await Promise.all([getTranslations(), requireProfile()]);
  return (
    <>
      <CollapsiblePageHeader title={t('nav.masters')}>
        <p className="lede">{t('masters.lede')}</p>
        <nav aria-label={t('nav.masters')} className="filters subnav">
          {Object.entries(MASTERS).filter(([, def]) => mayView(def, profile.role)).map(([slug]) => (
            <NavLink key={slug} href={`/masters/${slug}`}>
              {t(`masters.${slug}`)}
            </NavLink>
          ))}
          <NavLink href="/masters/mixes">{t('masters.mixes')}</NavLink>
        </nav>
      </CollapsiblePageHeader>
      <div className="card">{children}</div>
    </>
  );
}
