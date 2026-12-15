import { ListLink as Link } from '@/components/list-link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Icon } from '@/components/icons';
import { RupeesInput } from '@/components/form';
import { PayPeople } from '@/components/pay-people';
import { CollapsiblePageHeader } from '@/components/collapsible-page-header';
import { LedgerShare } from '@/components/ledger-share';
import { LedgerToShare } from '@/components/ledger-to-share';
import { monthsTable, personPdf } from '@/components/ledger-pdf/person';
import { askedDates, cutsMonth, salaryStatement, skillBetween } from '@/lib/ledger/person-statement';
import { getWorkingFirm, requireProfile } from '@/lib/auth';
import { showPaise } from '@/lib/money';
import { createClient } from '@/lib/supabase/server';
import { pfMonthly, pfRate, pfTyped, salaryLedger, salaryPeriod, salaryRow } from '@/lib/wages';
import { rupeesInWords } from '@/lib/words';
import { showDate, todayInIndia } from '../../entries/data';
import { showMonth } from '../../labour/data';
import { BalanceCell, MoneyCell, Stat } from '../../party/shared';
import { payPeople } from '../../pay/actions';
import { payAccounts } from '../../pay/data';
import { addSalaryMoney, removeSalaryMoney } from '../actions';
import { loadSalaryPeople, TAB_PATH } from '../data';
import { PeriodBar, periodQuery } from '../period';
import { PfBox } from '../pf-box';
import { SubmitButton } from '@/components/submit-button';
import { canRemoveLine } from '@/lib/lines';

/**
 * One person's salary slip for a period (a worker's: a month, typed on the Skill sheet): PF, advances and deductions taken off;
 * what was left from before, paid and left. Below it, their money lines and their ledger month by month.
 */
export default async function SalarySlipPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ month?: string; from?: string; to?: string; error?: string; current?: string; ledger_from?: string; ledger_to?: string }>;
}) {
  const profile = await requireProfile('owner', 'office');
  const { id } = await params;
  const t = await getTranslations();
  const today = todayInIndia();
  const asked = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const db = await createClient();
  // The banks it can be paid from load alongside the person, not after.
  const accountsLoad = getWorkingFirm().then((working) => (working ? payAccounts(db, profile.role, working.firm.id) : []));
  const [[person], accounts, working] = await Promise.all([loadSalaryPeople(db, today, id, asked.current === '1'), accountsLoad, getWorkingFirm()]);
  if (!person) notFound();
  // Staff: a fixed salary for the period. A worker's is typed by the month.
  const staff = person.kind === 'staff';
  const period = salaryPeriod(staff ? asked : { month: asked.month ?? asked.from?.slice(0, 7) ?? today.slice(0, 7) }, today);
  const figures = salaryRow(person.person, period.from, period.to);
  const cuts = figures.pf + figures.advance + figures.deduction;
  const ledger = salaryLedger(person.person);
  // What is left up to this month, offered beside the amount.
  const ledgerLeft = ledger.filter((m) => m.month <= today.slice(0, 7)).at(-1)?.balance ?? 0;
  const current = staff && asked.current === '1';
  const query = periodQuery(period, current);
  const pfMonth = period.from.slice(0, 7);
  // The PF box: what each month cuts from the month shown on (an old month shows what the rate cut).
  const pfBox = pfMonthly(person.person, pfMonth);
  // A Skill worker's ledger can be shared for any dates (?ledger_from=, ?ledger_to=); all else here stays by the month.
  const first = [...person.money.map((m) => m.money_date), ...ledger.slice(0, 1).map((m) => `${m.month}-01`)].sort()[0] ?? today;
  const dates = staff ? null : askedDates({ from: asked.ledger_from, to: asked.ledger_to }, first, today);
  const keepDates: Record<string, string> = dates ? { ledger_from: dates.from, ledger_to: dates.to } : {};
  const shown = dates && !dates.error ? dates : period;
  // The slip's net and signatures are for a staff member's period or a worker's whole month (this month: up to today), never part of one or several.
  const slip = staff || (shown.from === `${shown.to.slice(0, 7)}-01` && (!cutsMonth(shown.from, shown.to) || shown.to === today));
  const net = shown === period ? figures.net : salaryRow(person.person, shown.from, shown.to).net;
  // The statement for the shared PDF, closing on the slip's own figure, or for the dates asked for.
  const firmName = working?.firm.name ?? null;
  const netWords = rupeesInWords(Math.max(figures.net, 0));
  const statement = (shown === period ? salaryStatement : skillBetween)({ ...person.person, money: person.money }, shown.from, shown.to);
  const pdf = { ...personPdf(statement, {
    t, firm: firmName, name: person.name, from: shown.from, to: shown.to, today, salary: true,
    details: [
      t(`options.worker_kind.${person.kind}`),
      // A worker's rate is the daily report's price, not their pay: never on anything they are given.
      staff && person.rate_paise !== null ? `${showPaise(Number(person.rate_paise))} ${t(`report.labour.per.${person.kind}`)}` : '',
      person.phone ?? '',
    ].filter(Boolean),
  }),
  // What the slip has besides: the net salary, in words too, and where both sign.
  lines: [
    slip && `${t('salary.net')}: ${[showPaise(net), rupeesInWords(Math.max(net, 0))].filter(Boolean).join(' · ')}`,
    !staff && cutsMonth(shown.from, shown.to) && t('pdf.dates.rule'),
  ].filter((line): line is string => Boolean(line)),
  sections: monthsTable(ledger, statement, shown.from, shown.to, t),
  signs: slip ? [{ role: t('salary.signWorker') }, { role: t('salary.signOffice') }] : undefined,
  };
  const fileName = `${t('pdf.ledgerOf', { name: person.name })} ${shown.from} to ${shown.to}`;

  return (
    <>
      <CollapsiblePageHeader className="no-print"
        back={{ href: `${TAB_PATH[person.is_operator ? 'operator' : person.kind]}?${query}`, label: t('salary.title') }}
        title={person.name}
        subtitle={<>
          {t(`options.worker_kind.${person.kind}`)}
          {/* A worker's rate is the daily report's price, not their pay: never shown with their salary. */}
          {staff && person.rate_paise !== null && ` · ${showPaise(Number(person.rate_paise))} ${t(`report.labour.per.${person.kind}`)}`}
          {person.phone && ` · ${person.phone}`}
        </>}
        actions={<Link href={`/salary/${id}/opening`} className="btn ghost">{t(person.opening ? 'labour.opening.change' : 'labour.opening.button')}</Link>}
        bar={<>
          <span className="cph-context"><span className="cph-figure-label">{t('salary.periodLabel')}</span> <b>{showDate(period.from)} – {showDate(period.to)}</b></span>
          <span className="cph-figure minor"><span className="cph-figure-label">{t('salary.salary')}</span> <b data-cph-to="earned">{showPaise(figures.salary)}</b></span>
          <span className="cph-figure minor"><span className="cph-figure-label">{t('salary.cuts')}</span> <b data-cph-to="cuts">{showPaise(cuts)}</b></span>
          <span className="cph-figure"><span className="cph-figure-label">{t(figures.balance < 0 ? 'party.statuses.extra' : 'party.balance')}</span> <b className={figures.balance > 0 ? 'owe' : 'done'} data-cph-to="balance">{showPaise(figures.balance)}</b></span>
          {working && (working.firm.runs_labour || !person.is_operator) && <a href="#money" className="btn">{t('quick.pay')}</a>}
        </>}
      >
        <PeriodBar path={`/salary/${id}`} period={period} today={today} t={t} monthOnly={!staff} current={staff ? current : undefined} keep={keepDates} />
        {/* The period's sums as cards, as on a labour family's page (owner asked 2026-12-07); the same figures as the slip. */}
        <div className="calc" aria-label={t('party.summary')}>
          {figures.before !== 0 && <>
            <Stat label={t(figures.before > 0 ? 'salary.fromBefore' : 'salary.extraBefore')} value={showPaise(figures.before)} tone={figures.before > 0 ? 'owe' : 'done'} />
            <span className="op" aria-hidden="true">+</span>
          </>}
          <Stat label={t('salary.salary')} value={showPaise(figures.salary)} morph="earned"
            note={staff ? undefined : t('salary.workedNote', { days: figures.days, ot: figures.otHours })} />
          <span className="op" aria-hidden="true">−</span>
          <Stat label={t('salary.cuts')} value={showPaise(cuts)} morph="cuts"
            note={[figures.pf && `${t('salary.pf')} ${showPaise(figures.pf)}`, figures.advance && `${t('salary.advance')} ${showPaise(figures.advance)}`,
              figures.deduction && `${t('salary.deduction')} ${showPaise(figures.deduction)}`].filter(Boolean).join(' · ') || undefined} />
          <span className="op" aria-hidden="true">−</span>
          <Stat label={t('salary.paid')} value={showPaise(figures.paid)} />
          <span className="op" aria-hidden="true">=</span>
          {figures.balance < 0
            ? <Stat label={t('party.statuses.extra')} value={showPaise(figures.balance)} tone="done" note={t('labour.extraNote')} morph="balance" />
            : <Stat label={t('party.balance')} value={showPaise(figures.balance)} tone={figures.balance > 0 ? 'owe' : 'done'} note={t(figures.balance > 0 ? 'party.balanceNote' : 'party.nothingLeft')} morph="balance" />}
        </div>
      </CollapsiblePageHeader>
      {asked.error && <p className="banner bad">{t.has(`labour.errors.${asked.error}`) ? t(`labour.errors.${asked.error}`) : asked.error}</p>}

      {!staff && (
        <LedgerToShare t={t} path={`/salary/${id}`} names={{ from: 'ledger_from', to: 'ledger_to' }} keep={{ month: period.month! }} dates={dates} first={first} today={today}
          pdf={pdf} fileName={fileName} />
      )}

      <h2 id="money">{t('salary.moneyTitle', { name: person.name })}</h2>
      <p className="muted no-print">{t('salary.moneyLede')}</p>
      <div className="no-print">
        {working && (working.firm.runs_labour || !person.is_operator) && <PayPeople single rows={[{ id, name: person.name, left: ledgerLeft }]} accounts={accounts} today={today} save={payPeople.bind(null, 'salary')} />}
        <details className="tax-paid">
          <summary className="btn ghost">{t('pay.deduction')}</summary>
          <form action={addSalaryMoney.bind(null, id, query)} className="card labour-form">
            <div className="field">
              <label htmlFor="m-date">{t('labour.date')}</label>
              <input id="m-date" type="date" name="date" required defaultValue={today} max={today} />
            </div>
            <div className="field">
              <label htmlFor="m-amount">{t('labour.amount')}</label>
              <RupeesInput input={{ id: 'm-amount', name: 'amount', required: true }} />
            </div>
            <div className="field">
              <label htmlFor="m-note">{t('labour.reason')}</label>
              <input id="m-note" name="note" required />
            </div>
            <div className="labour-form-end"><SubmitButton className="btn">{t('labour.save')}</SubmitButton></div>
          </form>
        </details>
      </div>

      {person.money.length === 0 ? (
        <p className="card empty-state">{t('salary.noMoney')}</p>
      ) : (
        <div className="card table-wrap flush">
          <table className="ledger">
            <thead>
              <tr>
                <th>{t('labour.date')}</th>
                <th>{t('labour.moneyKind')}</th>
                <th className="num">{t('labour.amount')}</th>
                <th>{t('labour.method')}</th>
                <th>{t('labour.reason')}</th>
                <th className="no-print" />
              </tr>
            </thead>
            <tbody>
              {[...person.money].reverse().map((l) => (
                <tr key={l.id}>
                  <td className="nowrap">{showDate(l.money_date)}</td>
                  <td>{l.kind === 'payment' ? t('salary.kindPaid') : t(`labour.kinds.${l.kind}`)}</td>
                  <MoneyCell paise={Number(l.amount_paise)} />
                  <td>{l.entry_id ? <Link href={`/entries/${l.entry_id}`} className="underline">{t(`labour.methods.${l.method}`)}</Link> : l.method ? t(`labour.methods.${l.method}`) : '–'}</td>
                  <td>{l.note}</td>
                  <td className="no-print">
                    {canRemoveLine(profile, l) && (
                      <form action={removeSalaryMoney.bind(null, id, l.id, query)}>
                        <SubmitButton className="btn ghost small">{t('labour.remove')}</SubmitButton>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <article className="card slip">
        <header className="slip-head">
          <div>
            <p className="muted">{t('salary.slip')}</p>
            <h2 className="slip-name">{person.name}</h2>
            <p className="muted">
              {t(`options.worker_kind.${person.kind}`)}
              {/* A worker's rate is the daily report's price, not their pay: never on their slip. */}
              {staff && person.rate_paise !== null && ` · ${showPaise(Number(person.rate_paise))} ${t(`report.labour.per.${person.kind}`)}`}
              {person.phone && ` · ${person.phone}`}
            </p>
          </div>
          <div className="slip-period">
            <p className="muted">{t('salary.periodLabel')}</p>
            <p><strong>{showDate(period.from)} – {showDate(period.to)}</strong></p>
            {staff && <LedgerShare data={pdf} fileName={fileName} />}
          </div>
        </header>

        <dl className="bill-totals slip-totals">
          {staff ? (
            <div><dt>{t('salary.fixed', { rate: showPaise(Number(person.rate_paise ?? 0)) })}</dt><dd>{showPaise(figures.salary)}</dd></div>
          ) : (
            <>
              <div>
                <dt>{t('salary.days')} <Link href={`/salary/labour?month=${period.month}#${id}`} className="underline no-print">{t('salary.typeDays')}</Link></dt>
                <dd>{figures.days || '–'}</dd>
              </div>
              <div><dt>{t('salary.otHours')}</dt><dd>{figures.otHours || '–'}</dd></div>
            </>
          )}
          <div><dt>{t('salary.salary')}</dt><dd>{showPaise(figures.salary)}</dd></div>
          <div>
            <dt className="pf-cell">
              {pfTyped(person.person.pf, pfMonth) === null ? t('salary.pfLess', { rate: pfRate(person.person.pfRates, pfMonth) / 100 }) : t('salary.pfLessTyped')}
              <PfBox key={`${pfMonth}/${pfBox}`} id={id} month={pfMonth} paise={pfBox} label={t('salary.pfBox', { name: person.name, month: showMonth(pfMonth) })} />
            </dt>
            <dd>{showPaise(figures.pf)}</dd>
          </div>
          <div><dt>{t('salary.advanceLess')}</dt><dd>{showPaise(figures.advance)}</dd></div>
          <div><dt>{t('salary.deductionLess')}</dt><dd>{showPaise(figures.deduction)}</dd></div>
          <div><dt><strong>{t('salary.net')}</strong></dt><dd><strong>{showPaise(figures.net)}</strong></dd></div>
          {figures.before !== 0 && <div><dt>{t(figures.before > 0 ? 'salary.beforeOwed' : 'salary.beforeExtra')}</dt><dd>{showPaise(figures.before)}</dd></div>}
          <div><dt>{t('salary.paidLess')}</dt><dd>{showPaise(figures.paid)}</dd></div>
          <div>
            <dt><strong>{t(figures.balance < 0 ? 'party.statuses.extra' : 'salary.left')}</strong></dt>
            <dd className={figures.balance < 0 ? 'plus' : figures.balance > 0 ? 'minus' : undefined}><strong>{showPaise(figures.balance)}</strong></dd>
          </div>
        </dl>
        <p className="slip-words"><span className="muted">{t('salary.netInWords')}</span> {netWords}</p>
        <div className="slip-sign">
          <span>{t('salary.signWorker')}</span>
          <span>{t('salary.signOffice')}</span>
        </div>
      </article>

      <h2>{t('labour.ledgerTitle')}</h2>
      {ledger.length === 0 ? (
        <p className="card empty-state">{t('salary.noLedger')}</p>
      ) : (
        <div className="card table-wrap flush">
          <table className="ledger statement">
            <thead>
              <tr>
                <th>{t('labour.month')}</th>
                {!staff && <th className="num">{t('salary.days')}</th>}
                {!staff && <th className="num">{t('salary.otHours')}</th>}
                <th className="num">{t('salary.salary')}</th>
                <th className="num">{t('salary.pf')}</th>
                <th className="num">{t('salary.advance')}</th>
                <th className="num">{t('salary.deduction')}</th>
                <th className="num">{t('salary.before')}</th>
                <th className="num">{t('salary.paid')}</th>
                <th className="num">{t('salary.left')}</th>
              </tr>
            </thead>
            <tbody>
              {ledger.map((m) => (
                <tr key={m.month} className={m.balance < 0 ? 'extra-month' : undefined}>
                  <td className="particulars">
                    <Link href={`/salary/${id}?month=${m.month}`} className="underline">{showMonth(m.month)}</Link>
                    {m.opening !== 0 && <span className="ledger-note">{t(m.opening < 0 ? 'labour.opening.inLedgerExtra' : 'labour.opening.inLedgerPay', { amount: showPaise(Math.abs(m.opening)) })}</span>}
                  </td>
                  {!staff && <td className="num">{m.days || '–'}</td>}
                  {!staff && <td className="num">{m.otHours || '–'}</td>}
                  <MoneyCell paise={m.salary} />
                  <MoneyCell paise={m.pf} />
                  <MoneyCell paise={m.advance} />
                  <MoneyCell paise={m.deduction} />
                  <BalanceCell paise={m.before} t={t} />
                  <MoneyCell paise={m.paid} />
                  <BalanceCell paise={m.balance} t={t} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
