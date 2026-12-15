import Form from 'next/form';
import type { getTranslations } from 'next-intl/server';
import { ListLink as Link } from '@/components/list-link';
import { LedgerShare, type LedgerPdfData } from '@/components/ledger-share';
import { salaryPeriod, lastMonth } from '@/lib/wages';
import { Stat } from '@/app/(app)/party/shared';

/**
 * A worker's or labour family's ledger for any dates (owner decision 2026-12-15): From and To, what the ledger says for
 * them, and Share ledger / Download PDF. With no dates it is the month the page shows. `names` are the two dates' names
 * in the address, `keep` what else the address must keep.
 */
export function LedgerToShare({ t, path, names, keep, dates, first, today, pdf, fileName }: {
  t: Awaited<ReturnType<typeof getTranslations>>;
  path: string;
  names: { from: string; to: string };
  keep: Record<string, string>;
  dates: { from: string; to: string; error?: string } | null;
  /** The ledger's first date. */
  first: string;
  today: string;
  pdf: LedgerPdfData;
  fileName: string;
}) {
  const href = (from?: string, to?: string) => `${path}?${new URLSearchParams({ ...keep, ...(from && to ? { [names.from]: from, [names.to]: to } : {}) })}`;
  const chip = (label: string, from?: string, to?: string) => (
    <Link href={href(from, to)} scroll={false} className={`chip${dates?.from === from && dates?.to === to ? ' on' : ''}`}>{label}</Link>
  );
  const month = today.slice(0, 7);
  const before = salaryPeriod({ month: lastMonth(month) }, today);
  return (
    <section className="card ledger-dates no-print" aria-labelledby="ledger-dates">
      <h2 id="ledger-dates">{t('pdf.dates.title')}</h2>
      <nav className="filters" aria-label={t('salary.period')}>
        {chip(t('pdf.dates.monthShown'))}
        {chip(t('ledger.allTransactions'), first, today)}
        {chip(t('salary.thisMonth'), `${month}-01`, today)}
        {chip(t('salary.lastMonth'), before.from, before.to)}
      </nav>
      <Form action={path} scroll={false} className="ledger-filters">
        {Object.entries(keep).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
        {(['from', 'to'] as const).map((end) => (
          <div className="field" key={`${end}${dates?.[end]}`}>
            <label htmlFor={`share-${end}`}>{t(`ledger.${end}`)}</label>
            <input id={`share-${end}`} type="date" name={names[end]} defaultValue={dates?.[end] ?? ''} max={today} />
          </div>
        ))}
        <button type="submit" className="btn ghost">{t('ledger.show')}</button>
      </Form>
      <p className="muted hint">{t('pdf.dates.rule')}</p>
      {dates?.error ? <p className="banner bad" role="alert">{t(`pdf.dates.errors.${dates.error}`)}</p> : <>
        <p><strong>{pdf.period}</strong></p>
        <div className="stats">
          {pdf.summary.map((x) => <Stat key={x.label} label={x.label} value={x.value} tone={x.tone === 'minus' ? 'owe' : x.tone === 'plus' ? 'done' : undefined} />)}
        </div>
        <LedgerShare data={pdf} fileName={fileName} />
      </>}
    </section>
  );
}
