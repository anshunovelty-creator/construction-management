import { ListLink as Link } from '@/components/list-link';
import { getTranslations } from 'next-intl/server';
import { AutoForm } from '@/components/auto-form';
import { LedgerShare, type TablePdfData } from '@/components/ledger-share';
import { SearchSelect } from '@/components/search-select';
import { Tabs } from '@/components/tabs';
import { requireProfile } from '@/lib/auth';
import { showPaise } from '@/lib/money';
import { QTY, stockLines, stockRegister, usedNote, valueOf, type Used } from '@/lib/stock';
import { createClient } from '@/lib/supabase/server';
import { loadNames, showDate, todayInIndia } from '../entries/data';
import { Arrivals, type ArrivalRow } from './arrivals';
import { CollapsiblePageHeader } from '@/components/collapsible-page-header';
import { canRemoveLine } from '@/lib/lines';

interface UseRow extends Used { id: string; remark: string; mix_name: string; rate_paise: number | string | null }

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Stock at each site, whichever firm paid for it, for a period: what was there at the start, what arrived (typed by
 * the supervisors), what was used (from the daily reports) and what is left. Supervisors see their own sites only.
 */
export default async function StockPage({ searchParams }: {
  searchParams: Promise<{ tab?: string; error?: string; site?: string; from?: string; to?: string }>;
}) {
  const profile = await requireProfile();
  const params = await searchParams;
  const today = todayInIndia();
  const to = DATE.test(params.to ?? '') ? params.to! : today;
  const from = DATE.test(params.from ?? '') && params.from! <= to ? params.from! : `${to.slice(0, 8)}01`;
  const t = await getTranslations();
  const db = await createClient();
  const [{ data: sites }, { data: units }, { data: materials }, names] = await Promise.all([
    db.from('sites').select('id, name').eq('is_active', true).order('name'),
    db.from('units').select('id, name').eq('is_active', true).order('name'),
    db.from('materials').select('id, name, is_active, item_kind, unit:units(name)').order('name')
      .returns<{ id: string; name: string; is_active: boolean; item_kind: string; unit: { name: string } | null }[]>(),
    loadNames(db),
  ]);
  const siteChoices = (sites ?? []).map((x) => ({ value: x.id as string, label: x.name as string }));
  const site = siteChoices.some((s) => s.value === params.site) ? params.site! : '';

  // Everything up to the period's end: the opening stock needs what came before it.
  let inQuery = db.from('stock_in_rows').select('*').lte('entry_date', to);
  let useQuery = db.from('material_use').select('id, site_id, material_id, use_date, quantity, rate_paise, remark, mix_name').lte('use_date', to);
  if (site) {
    inQuery = inQuery.eq('site_id', site);
    useQuery = useQuery.eq('site_id', site);
  }
  const [{ data: inData }, { data: useData }] = await Promise.all([
    inQuery.order('entry_date', { ascending: false }).returns<ArrivalRow[]>(),
    useQuery.order('use_date', { ascending: false }).order('created_at', { ascending: false }).returns<UseRow[]>(),
  ]);
  const bought = inData ?? [];
  const used = useData ?? [];
  const arrivedRows = bought.filter((r) => r.entry_date >= from);
  const usedRows = used.filter((r) => r.use_date >= from);

  const material = new Map((materials ?? []).map((m) => [m.id, m]));
  const unitOf = (id: string) => material.get(id)?.unit?.name ?? '';
  const qty = (n: number, id: string) => `${QTY.format(n)} ${unitOf(id)}`.trim();
  const siteName = (id: string) => names.sites.get(id) ?? '';
  const sortName = (s: { material_id: string; site_id: string }) => `${material.get(s.material_id)?.name ?? ''} ${siteName(s.site_id)}`;
  const lines = stockRegister(bought, used, from, to).sort((a, b) => sortName(a).localeCompare(sortName(b)));
  const value = lines.reduce((sum, s) => sum + valueOf(Math.max(s.closing, 0), s.rate), 0);
  // A use is valued at the rate the supervisor gave it, else the average rate of what had arrived at that site by that
  // day, as on its daily report.
  const rateOn = (r: UseRow) => r.rate_paise !== null ? Number(r.rate_paise)
    : stockLines(bought.filter((b) => b.site_id === r.site_id && b.material_id === r.material_id), [], r.use_date)[0]?.rate ?? null;
  const usedValue = usedRows.reduce((sum, r) => sum + valueOf(Number(r.quantity), rateOn(r)), 0);
  const period = `${showDate(from)} – ${showDate(to)}`;
  const rateText = (rate: number | null) => (rate === null ? '–' : showPaise(Math.round(rate)));
  // Every tab in one PDF (which tab is open is known only to the browser), what moved oldest first.
  const col = (key: string, width: number, num = false) => ({ label: t(key), width, num });
  const pdf: TablePdfData = {
    firm: '',
    title: t('stock.title'),
    details: [site ? siteName(site) : t('stock.allSites')],
    period: t('ledger.period', { from: showDate(from), to: showDate(to) }),
    printedOn: t('ledger.printedOn', { date: showDate(today) }),
    summary: [{ label: t('stock.usedValue'), value: showPaise(usedValue) }, { label: t('stock.value'), value: showPaise(value) }],
    sections: [
      {
        title: t('stock.register'),
        head: [col('stock.material', 3), col('stock.site', 2.4), col('stock.opening', 2, true), col('stock.boughtQty', 2, true), col('stock.usedQty', 2, true), col('stock.left', 2, true), col('stock.avgRate', 1.9, true), col('stock.leftValue', 2.1, true)],
        rows: lines.map((x) => ({ cells: [material.get(x.material_id)?.name ?? '', siteName(x.site_id), qty(x.opening, x.material_id), x.arrived ? qty(x.arrived, x.material_id) : '–', x.used ? qty(x.used, x.material_id) : '–',
          { text: qty(x.closing, x.material_id), bold: true, tone: x.closing < 0 ? 'minus' : undefined }, rateText(x.rate), showPaise(valueOf(Math.max(x.closing, 0), x.rate))] })),
        empty: t('stock.none'),
      },
      {
        title: t('arrivals.tab'),
        head: [col('arrivals.date', 2), col('arrivals.material', 3), col('arrivals.site', 2.4), col('arrivals.quantity', 2.2, true), col('arrivals.rateShort', 2, true), col('arrivals.cost', 2.2, true), col('arrivals.note', 3)],
        rows: [...arrivedRows].reverse().map((r) => ({ cells: [showDate(r.entry_date), material.get(r.material_id)?.name ?? '', siteName(r.site_id), qty(Number(r.quantity), r.material_id),
          r.rate_paise === null ? '–' : showPaise(Number(r.rate_paise)), r.amount_paise === null ? '–' : showPaise(Number(r.amount_paise)), r.note] })),
        empty: t('arrivals.none'),
      },
      {
        title: t('stock.usedTab'),
        head: [col('stock.date', 2), col('stock.material', 3), col('stock.site', 2.4), col('stock.usedQty', 2.2, true), col('stock.rate', 2, true), col('stock.amount', 2.2, true), col('stock.remark', 3)],
        rows: [...usedRows].reverse().map((r) => ({ cells: [showDate(r.use_date), material.get(r.material_id)?.name ?? '', siteName(r.site_id), qty(Number(r.quantity), r.material_id),
          rateText(rateOn(r)), showPaise(valueOf(Number(r.quantity), rateOn(r))), usedNote(r)] })),
        empty: t('stock.noneUsed'),
      },
    ],
    pageLabel: t('pdf.page', { page: '{page}', pages: '{pages}' }),
  };
  const passbookLink = (s: { site_id: string; material_id: string }) =>
    `/stock/material?site=${s.site_id}&material=${s.material_id}&from=${from}&to=${to}`;

  return (
    <>
      <CollapsiblePageHeader title={t('stock.title')}
        actions={<LedgerShare data={pdf} label={t('pdf.sharePdf')} fileName={`${t('stock.title')} - ${site ? siteName(site) : t('stock.allSites')} - ${period}`} />}
        bar={<span className="cph-context"><b>{site ? siteName(site) : t('stock.allSites')} · {period}</b></span>}>
        <p className="lede no-print">{t('stock.lede')}</p>
        {params.error && (
          <p role="alert" className="error form-error">
            {t.has(`arrivals.errors.${params.error}`) ? t(`arrivals.errors.${params.error}`) : params.error}
          </p>
        )}

        <AutoForm action="/stock" className="card report-bar no-print">
          <label className="activity-field grow">
            <span>{t('stock.site')}</span>
            <SearchSelect name="site" defaultValue={site} options={siteChoices} emptyLabel={t('stock.allSites')}
              placeholder={t('stock.allSites')} submitOnPick />
          </label>
          <label className="activity-field">
            <span>{t('stock.from')}</span>
            <input type="date" name="from" defaultValue={from} max={to} required />
          </label>
          <label className="activity-field">
            <span>{t('stock.to')}</span>
            <input type="date" name="to" defaultValue={to} max={today} required />
          </label>
        </AutoForm>
      </CollapsiblePageHeader>

      <dl className="bill-totals">
        <div><dt>{t('stock.usedValue')}</dt><dd>{showPaise(usedValue)}</dd></div>
        <div className="grand"><dt>{t('stock.value')}</dt><dd>{showPaise(value)}</dd></div>
      </dl>

      <Tabs initial={params.tab ?? 'stock'} tabs={[
        { key: 'stock', label: t('stock.register'), count: lines.length, panel: lines.length === 0 ? (
          <p className="card empty">{t('stock.none')}</p>
        ) : (
          <div className="card table-wrap flush">
            <table className="ledger statement">
              <thead>
                <tr>
                  <th>{t('stock.material')}</th>
                  <th>{t('stock.site')}</th>
                  <th className="num">{t('stock.opening')}</th>
                  <th className="num">{t('stock.boughtQty')}</th>
                  <th className="num">{t('stock.usedQty')}</th>
                  <th className="num">{t('stock.left')}</th>
                  <th className="num">{t('stock.avgRate')}</th>
                  <th className="num">{t('stock.leftValue')}</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((s) => (
                  <tr key={`${s.material_id}|${s.site_id}`}>
                    <td><Link href={passbookLink(s)} className="underline">{material.get(s.material_id)?.name}</Link></td>
                    <td>{siteName(s.site_id)}</td>
                    <td className="num">{qty(s.opening, s.material_id)}</td>
                    <td className="num">{s.arrived ? qty(s.arrived, s.material_id) : <span className="muted">–</span>}</td>
                    <td className="num">{s.used ? qty(s.used, s.material_id) : <span className="muted">–</span>}</td>
                    <td className={s.closing < 0 ? 'num minus' : 'num'} title={s.closing < 0 ? t('stock.belowZero') : undefined}>
                      <strong>{qty(s.closing, s.material_id)}</strong>
                    </td>
                    <td className="num">{s.rate === null ? <span className="muted">–</span> : showPaise(Math.round(s.rate))}</td>
                    <td className="num">{showPaise(valueOf(Math.max(s.closing, 0), s.rate))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) },
        { key: 'arrived', label: t('arrivals.tab'), count: arrivedRows.length, panel: (
          <Arrivals page="/stock" rows={arrivedRows} t={t}
            materials={(materials ?? []).filter((m) => m.is_active && m.item_kind === 'consumable')
              .map((m) => ({ value: m.id, label: m.unit ? `${m.name} (${m.unit.name})` : m.name }))}
            units={(units ?? []).map((u) => ({ value: u.id as string, label: u.name as string }))} sites={siteChoices}
            materialName={(id) => material.get(id)?.name ?? ''} unitOf={unitOf}
            siteName={siteName} canRemove={(line) => canRemoveLine(profile, line)} />
        ) },
        { key: 'used', label: t('stock.usedTab'), count: usedRows.length, panel: usedRows.length === 0 ? (
          <p className="card empty">{t('stock.noneUsed')}</p>
        ) : (
          <div className="card table-wrap flush">
            <table className="ledger statement">
              <thead>
                <tr>
                  <th>{t('stock.date')}</th>
                  <th>{t('stock.material')}</th>
                  <th>{t('stock.site')}</th>
                  <th className="num">{t('stock.usedQty')}</th>
                  <th className="num">{t('stock.rate')}</th>
                  <th className="num">{t('stock.amount')}</th>
                  <th>{t('stock.remark')}</th>
                </tr>
              </thead>
              <tbody>
                {usedRows.map((r) => {
                  const rate = rateOn(r);
                  return (
                    <tr key={r.id}>
                      <td className="nowrap">
                        <Link href={`/report?site=${r.site_id}&date=${r.use_date}`} className="underline">{showDate(r.use_date)}</Link>
                      </td>
                      <td>{material.get(r.material_id)?.name}</td>
                      <td>{siteName(r.site_id)}</td>
                      <td className="num">{qty(Number(r.quantity), r.material_id)}</td>
                      <td className="num">{rate === null ? <span className="muted">–</span> : showPaise(Math.round(rate))}</td>
                      <td className="num">{showPaise(valueOf(Number(r.quantity), rate))}</td>
                      <td>{usedNote(r)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) },
      ]} />
    </>
  );
}
