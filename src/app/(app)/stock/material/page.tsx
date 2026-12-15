import { ListLink as Link } from '@/components/list-link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { LedgerShare, type LedgerPdfData } from '@/components/ledger-share';
import { StatementBody } from '@/components/statement-body';
import { requireProfile } from '@/lib/auth';
import { showPaise } from '@/lib/money';
import { passbook, QTY, usedNote, type Used } from '@/lib/stock';
import { createClient } from '@/lib/supabase/server';
import { showDate, todayInIndia } from '../../entries/data';
import type { ArrivalRow } from '../arrivals';
import { CollapsiblePageHeader } from '@/components/collapsible-page-header';

interface UseRow extends Used { id: string; remark: string; mix_name: string }

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * One material at one site, like a bank passbook: the stock at the start of the period, then each arrival and each use
 * from the daily reports, with what was left after it. ?site=&material=&from=&to=
 */
export default async function MaterialPassbookPage({ searchParams }: {
  searchParams: Promise<{ site?: string; material?: string; from?: string; to?: string }>;
}) {
  await requireProfile();
  const params = await searchParams;
  if (!UUID.test(params.site ?? '') || !UUID.test(params.material ?? '')) notFound();
  const today = todayInIndia();
  const to = DATE.test(params.to ?? '') ? params.to! : today;
  const from = DATE.test(params.from ?? '') && params.from! <= to ? params.from! : `${to.slice(0, 8)}01`;
  const t = await getTranslations();
  const db = await createClient();
  // A supervisor gets no site row (and no lines) for a site that is not theirs.
  const [{ data: site }, { data: material }, { data: inData }, { data: useData }] = await Promise.all([
    db.from('sites').select('id, name').eq('id', params.site!).maybeSingle(),
    db.from('materials').select('id, name, unit:units(name)').eq('id', params.material!)
      .returns<{ id: string; name: string; unit: { name: string } | null }[]>().maybeSingle(),
    db.from('stock_in_rows').select('*').eq('site_id', params.site!).eq('material_id', params.material!)
      .lte('entry_date', to).returns<ArrivalRow[]>(),
    db.from('material_use').select('id, site_id, material_id, use_date, quantity, remark, mix_name')
      .eq('site_id', params.site!).eq('material_id', params.material!).lte('use_date', to).order('created_at').returns<UseRow[]>(),
  ]);
  if (!site || !material) notFound();
  const { opening, lines } = passbook(inData ?? [], useData ?? [], from, to);
  const unit = material.unit?.name ?? '';
  const qty = (n: number) => `${QTY.format(n)} ${unit}`.trim();
  const closing = lines.at(-1)?.balance ?? opening;
  const period = `${showDate(from)} – ${showDate(to)}`;
  const isArrival = (row: ArrivalRow | UseRow): row is ArrivalRow => 'entry_date' in row;
  const noteOf = (row: ArrivalRow | UseRow) => (isArrival(row) ? row.note : usedNote(row));
  const cameIn = qty(lines.reduce((s, l) => s + l.in, 0));
  const wentOut = qty(lines.reduce((s, l) => s + l.out, 0));
  const tone = (n: number) => (n < 0 ? 'minus' as const : undefined);
  const pdf: LedgerPdfData = {
    firm: '',
    title: material.name,
    details: [`${t('stock.title')} · ${site.name}`],
    period: t('ledger.period', { from: showDate(from), to: showDate(to) }),
    printedOn: t('ledger.printedOn', { date: showDate(today) }),
    summary: [
      { label: t('stock.opening'), value: qty(opening), tone: tone(opening) },
      { label: t('stock.inQty'), value: cameIn },
      { label: t('stock.outQty'), value: wentOut },
      { label: t('stock.closing'), value: qty(closing), tone: tone(closing) },
    ],
    head: { date: t('stock.date'), particulars: t('stock.particulars'), debit: t('stock.inQty'), credit: t('stock.outQty'), balance: t('stock.left') },
    opening: { date: showDate(from), title: t('stock.opening'), debit: '', credit: '', balance: qty(opening) },
    rows: lines.map((l) => ({
      date: showDate(l.date),
      title: t(isArrival(l.row) ? 'stock.arrivedLine' : 'stock.usedLine'),
      detail: [isArrival(l.row) && l.row.rate_paise !== null && showPaise(Number(l.row.rate_paise)), noteOf(l.row)].filter(Boolean).join(' · ') || undefined,
      debit: l.in ? qty(l.in) : '',
      credit: l.out ? qty(l.out) : '',
      balance: qty(l.balance),
    })),
    empty: t('stock.noMoves'),
    closing: { date: showDate(to), title: t('stock.closing'), debit: cameIn, credit: wentOut, balance: qty(closing) },
    pageLabel: t('pdf.page', { page: '{page}', pages: '{pages}' }),
  };

  return (
    <>
      <CollapsiblePageHeader back={{ href: `/stock?site=${site.id}&from=${from}&to=${to}`, label: t('stock.title') }} title={material.name}
        actions={<LedgerShare data={pdf} label={t('pdf.sharePdf')} fileName={`${material.name} - ${site.name} - ${period}`} />}
        bar={<span className="cph-context"><b>{site.name} · {period}</b></span>} />

      <div className="card table-wrap flush">
        <table className="ledger statement">
          <thead>
            <tr>
              <th>{t('stock.date')}</th>
              <th>{t('stock.particulars')}</th>
              <th className="num">{t('stock.inQty')}</th>
              <th className="num">{t('stock.outQty')}</th>
              <th className="num">{t('stock.left')}</th>
            </tr>
          </thead>
          <StatementBody
            opening={<tr>
              <td className="nowrap">{showDate(from)}</td>
              <td><strong>{t('stock.opening')}</strong></td>
              <td /><td />
              <td className={opening < 0 ? 'num minus' : 'num'}><strong>{qty(opening)}</strong></td>
            </tr>}
            rows={lines.map((l) => (
              <tr key={l.row.id}>
                <td className="nowrap">
                  {isArrival(l.row) ? showDate(l.date) : (
                    <Link href={`/report?site=${site.id}&date=${l.date}`} className="underline">{showDate(l.date)}</Link>
                  )}
                </td>
                <td>
                  {isArrival(l.row) ? t('stock.arrivedLine') : t('stock.usedLine')}
                  {isArrival(l.row) && l.row.rate_paise !== null && <span className="muted"> · {showPaise(Number(l.row.rate_paise))}</span>}
                  {noteOf(l.row) && <span className="ledger-note">{noteOf(l.row)}</span>}
                </td>
                <td className="num">{l.in ? qty(l.in) : ''}</td>
                <td className="num">{l.out ? qty(l.out) : ''}</td>
                <td className={l.balance < 0 ? 'num minus' : 'num'}>{qty(l.balance)}</td>
              </tr>
            ))}
            closing={<tr>
              <td colSpan={2}>{t('stock.closing')}</td>
              <td className="num">{cameIn}</td>
              <td className="num">{wentOut}</td>
              <td className={closing < 0 ? 'num minus' : 'num'}><strong>{qty(closing)}</strong></td>
            </tr>} />
        </table>
      </div>
      {lines.length === 0 && <p className="hint">{t('stock.noMoves')}</p>}
    </>
  );
}
