import { ListLink as Link } from '@/components/list-link';
import type { getTranslations } from 'next-intl/server';
import { AutoForm } from '@/components/auto-form';
import { lastMonth } from '@/lib/wages';

type T = Awaited<ReturnType<typeof getTranslations>>;

/** The query string for a period: a whole month, or from–to dates. */
export const periodQuery = (p: { from: string; to: string; month?: string }, thisMonth = false) =>
  (p.month ? `month=${p.month}` : `from=${p.from}&to=${p.to}`) + (thisMonth ? '&current=1' : '');

/** Pick the salary period: this month, last month, any month, or (not for workers, typed by the month) any from–to dates. A pick opens straight away. */
export function PeriodBar({ path, period, today, t, monthOnly = false, current, keep: extra = {} }: { path: string; period: { from: string; to: string; month?: string }; today: string; t: T; monthOnly?: boolean; current?: boolean; /** Anything else the address must keep. */ keep?: Record<string, string> }) {
  const thisMonth = today.slice(0, 7);
  const kept = Object.entries({ ...(current && { current: '1' }), ...extra });
  const keep = kept.map(([name, value]) => `&${name}=${value}`).join('');
  const hidden = kept.map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />);
  return (
    <div className="card report-bar salary-bar no-print">
      <nav className="filters" aria-label={t('salary.period')}>
        <Link href={`${path}?month=${thisMonth}${keep}`} className={`chip${period.month === thisMonth ? ' on' : ''}`}>{t('salary.thisMonth')}</Link>
        <Link href={`${path}?month=${lastMonth(thisMonth)}${keep}`} className={`chip${period.month === lastMonth(thisMonth) ? ' on' : ''}`}>{t('salary.lastMonth')}</Link>
      </nav>
      <AutoForm action={path} className="date-filter">
        <label className="muted" htmlFor="salary-month">{t('salary.month')}</label>
        <input key={period.month} id="salary-month" type="month" name="month" defaultValue={period.month ?? ''} max={thisMonth} required />
        {hidden}
      </AutoForm>
      {!monthOnly && <AutoForm action={path} className="date-filter">
        <label className="muted" htmlFor="salary-from">{t('salary.from')}</label>
        <input key={`f${period.from}`} id="salary-from" type="date" name="from" defaultValue={period.from} max={today} required />
        <label className="muted" htmlFor="salary-to">{t('salary.to')}</label>
        <input key={`t${period.to}`} id="salary-to" type="date" name="to" defaultValue={period.to} max={today} required />
        {hidden}
      </AutoForm>}
      {/* A fixed salary counts to the end of last month; this switch (off by default) adds this month's. */}
      {current !== undefined && (
        <Link href={`${path}?${periodQuery(period, !current)}`} className={`chip${current ? ' on' : ''}`} role="switch" aria-checked={current}>
          {t('salary.includeThisMonth')}
        </Link>
      )}
    </div>
  );
}
