import { ListLink as Link } from '@/components/list-link';
import { getTranslations } from 'next-intl/server';
import { RowFilter } from '@/components/row-filter';
import { TaxPaid } from '@/components/tax-paid';
import { OtherFirm } from '@/components/other-firm';
import { getWorkingFirm, labourFirmElsewhere, requireProfile } from '@/lib/auth';
import { showPaise } from '@/lib/money';
import { createClient } from '@/lib/supabase/server';
import { payPerDay, pfCut, pfRate, salaryPeriod, salaryRow, type PersonKind } from '@/lib/wages';
import { showDate, todayInIndia } from '../entries/data';
import { showMonth } from '../labour/data';
import { BalanceCell, MoneyCell, Stat } from '../party/shared';
import { payAccounts } from '../pay/data';
import { saveSalaryMonth } from './actions';
import { loadSalaryPeople, onTab, shownTabs, TAB_LABEL, TAB_PATH, type SalaryTab } from './data';
import { MonthCells, MonthForm } from './month-cells';
import { PeriodBar, periodQuery } from './period';
import { PfSwitch } from './pf-switch';
import { CollapsiblePageHeader } from '@/components/collapsible-page-header';
import { BarFigure } from '@/app/(app)/party/shared';
import { AddRecord } from '@/app/(app)/masters/add-record';

/**
 * The Salary sheet for staff over a period, or for labour (whose days, OT and salary are typed here) over a month: what each earned, PF cut (switched per person, or for everyone),
 * advances and deductions taken off, what was left from before, what was paid and what is left. A name opens their
 * slip and ledger.
 */
export async function SalarySheet({ tab, searchParams }: { tab: SalaryTab; searchParams: Promise<{ month?: string; from?: string; to?: string; error?: string; taxError?: string; current?: string }> }) {
  const profile = await requireProfile('owner', 'office');
  const t = await getTranslations();
  const today = todayInIndia();
  const asked = await searchParams;
  const kind: PersonKind = tab === 'worker' ? 'worker' : 'staff';
  const labour = kind === 'worker';
  // Labour is typed by the month.
  const period = salaryPeriod(labour ? { month: asked.month ?? asked.from?.slice(0, 7) ?? today.slice(0, 7) } : asked, today);
  // Staff and operators: this month's fixed salary is added only when the switch is on.
  const current = !labour && asked.current === '1';
  const query = periodQuery(period, current);
  const path = TAB_PATH[tab];
  const pfMonth = period.from.slice(0, 7);
  const inPeriod = (date: string) => date >= period.from && date <= period.to;

  // PF is cut month by month, so what was deposited is shown beside it for a whole month only. Staff and skill workers
  // are deposited together, so it is every firm's deposit for the month.
  const db = await createClient();
  const working = await getWorkingFirm();
  // Operators are paid from the money of the firm that runs the machines.
  if (tab === 'operator' && !working?.firm.runs_labour) return <OtherFirm firm={(await labourFirmElsewhere()) ?? ''} />;
  const [accounts, taxes] = await Promise.all([
    working ? payAccounts(db, profile.role, working.firm.id) : [],
    period.month ? db.from('tax_rows').select('amount_paise').eq('account', 'pf_paid').eq('month', period.month) : null,
  ]);
  const pfPaid = taxes ? (taxes.data ?? []).reduce((s, r) => s + Number(r.amount_paise), 0) : null;
  const rows = (await loadSalaryPeople(db, today, undefined, current))
    .filter((p) => onTab(p, tab))
    .map((p) => ({ ...p, ...salaryRow(p.person, period.from, period.to), cut: pfCut(p.kind, p.person.pf, pfMonth) }))
    // Everyone on the list, and anyone else with money left either way.
    .filter((r) => (r.is_active && (labour || r.rate_paise !== null))
      || r.salary !== 0 || r.money.some((m) => inPeriod(m.money_date))
      || r.before !== 0 || r.balance !== 0);
  const sum = (key: 'days' | 'otHours' | 'salary' | 'pf' | 'advance' | 'deduction' | 'net' | 'paid') => rows.reduce((s, r) => s + r[key], 0);
  // To pay and extra paid are kept apart in totals, never netted off against each other.
  const toPay = (key: 'before' | 'balance') => rows.reduce((s, r) => s + Math.max(r[key], 0), 0);
  const extra = rows.reduce((s, r) => s + Math.min(r.balance, 0), 0);
  const allCut = rows.length > 0 && rows.every((r) => r.cut);
  const table = (
    <div className="card table-wrap flush">
      <table id="salary-sheet" className={`ledger salary-table salary-sheet${labour ? ' skill-sheet' : ''}`}>
        <thead>
          <tr>
            <th>{t('salary.name')}</th>
            {labour && <th className="num">{t('salary.perDay')}</th>}
            {labour && <th className="num">{t('salary.days')}</th>}
            {labour && <th className="num">{t('salary.otHours')}</th>}
            <th className="num">{t('salary.salary')}</th>
            <th className="num">
              <span className="pf-cell">
                {t('salary.pf')}
                <PfSwitch ids={rows.map((r) => r.id)} month={pfMonth} cut={allCut}
                  labelOn={t('salary.pfOnAll', { month: pfMonth })} labelOff={t('salary.pfOffAll', { month: pfMonth })} />
              </span>
            </th>
            <th className="num">{t('salary.advance')}</th>
            <th className="num">{t('salary.deduction')}</th>
            <th className="num">{t('salary.net')}</th>
            <th className="num">{t('salary.before')}</th>
            <th className="num">{t('salary.paid')}</th>
            <th className="num">{t('salary.left')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} id={r.id} data-name={r.name}>
              <td>
                <Link href={`/salary/${r.id}?${query}`} className="underline"><strong>{r.name}</strong></Link>
                {!r.is_active && <span className="pill common small-pill">{t('salary.inactive')}</span>}
              </td>
              {labour ? (
                <MonthCells key={`${period.month}/${r.days}/${r.otHours}/${r.salary}/${payPerDay(r.person.months, pfMonth)}`} id={r.id} name={r.name}
                  pay={payPerDay(r.person.months, pfMonth)} days={r.days} ot={r.otHours} salary={r.salary}
                  pfBp={r.cut ? pfRate(r.person.pfRates, pfMonth) : 0} advance={r.advance} deduction={r.deduction} before={r.before} paid={r.paid}
                  pfSwitch={<PfSwitch ids={[r.id]} month={pfMonth} cut={r.cut}
                    labelOn={t('salary.pfOn', { name: r.name, month: pfMonth })} labelOff={t('salary.pfOff', { name: r.name, month: pfMonth })} />} />
              ) : <><MoneyCell paise={r.salary} />
              <td className="num">
                <span className="pf-cell">
                  {r.pf ? showPaise(r.pf) : <span className="muted">–</span>}
                  <PfSwitch ids={[r.id]} month={pfMonth} cut={r.cut}
                    labelOn={t('salary.pfOn', { name: r.name, month: pfMonth })} labelOff={t('salary.pfOff', { name: r.name, month: pfMonth })} />
                </span>
              </td>
              <MoneyCell paise={r.advance} />
              <MoneyCell paise={r.deduction} />
              <MoneyCell paise={r.net} strong />
              <BalanceCell paise={r.before} t={t} />
              <MoneyCell paise={r.paid} />
              <BalanceCell paise={r.balance} t={t} /></>}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td>{t('salary.total')}</td>
            {labour && <td />}
            {labour && <td className="num">{sum('days') || '–'}</td>}
            {labour && <td className="num">{sum('otHours') || '–'}</td>}
            <MoneyCell paise={sum('salary')} />
            <MoneyCell paise={sum('pf')} />
            <MoneyCell paise={sum('advance')} />
            <MoneyCell paise={sum('deduction')} />
            <MoneyCell paise={sum('net')} strong />
            <BalanceCell paise={toPay('before')} t={t} />
            <MoneyCell paise={sum('paid')} />
            <BalanceCell paise={toPay('balance')} t={t} />
          </tr>
        </tfoot>
      </table>
    </div>
  );

  return (
    <>
      <CollapsiblePageHeader title={t('salary.title')} bar={<>
        {labour && rows.length > 0 && <RowFilter table="salary-sheet" label={t('labour.search')} placeholder={t('labour.searchHint')} none={t('labour.searchNone')} />}
        {/* The month (or dates) being worked on stays in sight however far the sheet is scrolled. */}
        <span className="cph-context"><b>{period.month ? showMonth(period.month) : `${showDate(period.from)} – ${showDate(period.to)}`}</b></span>
        <BarFigure label={t('salary.left')} value={showPaise(toPay('balance'))} tone={toPay('balance') > 0 ? 'owe' : 'done'} to="left" />
        <Link href={`/salary/pay?kind=${tab}`} className="btn no-print">{t('pay.salaryButton')}</Link>
      </>}>
        <nav className="subnav no-print" aria-label={t('salary.title')}>
          {shownTabs(Boolean(working?.firm.runs_labour)).map((k) => (
            <Link key={k} href={`${TAB_PATH[k]}?${query}`} className="nav-link" aria-current={k === tab ? 'page' : undefined}>
              {t(TAB_LABEL[k])}
            </Link>
          ))}
        </nav>
        <p className="lede">{tab === 'operator' ? t('salary.ledeOperators', { firm: working?.firm.name ?? '' }) : t(kind === 'staff' ? 'salary.ledeStaff' : 'salary.ledeLabour')}</p>
        <div className="quick-add no-print"><div className="quick-buttons"><AddRecord kind={tab === 'worker' ? 'skill' : tab} icon="people" /></div></div>
        {asked.taxError && <p className="banner bad" role="alert">{asked.taxError}</p>}
        {asked.error && <p className="banner bad">{t(`labour.errors.${asked.error}`)}</p>}
        <PeriodBar path={path} period={period} today={today} t={t} monthOnly={labour} current={labour ? undefined : current} />
        <p className="muted">{t('salary.showing', { from: showDate(period.from), to: showDate(period.to) })}</p>
        <div className="stats one-row" aria-label={t('party.summary')}>
          <Stat label={t('salary.kpi.people')} value={String(rows.length)} />
          <Stat label={t('salary.salary')} value={showPaise(sum('salary'))}
            note={labour ? t('salary.kpi.salaryNoteDays', { days: sum('days'), ot: sum('otHours') }) : undefined} />
          <Stat label={t('salary.net')} value={showPaise(sum('net'))} note={t('salary.kpi.netNote')} />
          <Stat label={t('salary.before')} value={showPaise(toPay('before'))} tone={toPay('before') > 0 ? 'owe' : undefined} note={t('salary.kpi.beforeNote')} />
          <Stat morph="left" label={t('salary.left')} value={showPaise(toPay('balance'))} tone={toPay('balance') > 0 ? 'owe' : 'done'}
            note={t('salary.kpi.leftNote', { count: rows.filter((r) => r.balance > 0).length })} />
          {extra < 0 && <Stat label={t('party.statuses.extra')} value={showPaise(extra)} tone="done"
            note={t('salary.kpi.extraNote', { count: rows.filter((r) => r.balance < 0).length })} />}
        </div>
      </CollapsiblePageHeader>
      {pfPaid !== null && working && <TaxPaid reason="pf_paid" month={pfMonth} left={0} accounts={accounts} today={today} back={`${path}?${query}`} />}
      {pfPaid !== null && <p className="hint">{t('tax.pfHint')}</p>}
      {rows.length === 0 ? (
        <p className="card empty-state">{t('salary.none')}</p>
      ) : labour ? (
        <>
          <MonthForm key={period.month} action={saveSalaryMonth.bind(null, period.month!)}>{table}</MonthForm>
        </>
      ) : table}
    </>
  );
}
