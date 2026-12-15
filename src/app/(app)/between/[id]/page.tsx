import { loadFailed } from '@/lib/errors';
import { ListLink as Link } from '@/components/list-link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { AutoForm } from '@/components/auto-form';
import { FirmPopup } from '@/components/firm-popup';
import { ListLink } from '@/components/list-link';
import { CollapsiblePageHeader } from '@/components/collapsible-page-header';
import { LedgerShare, type LedgerPdfData } from '@/components/ledger-share';
import { StatementBody } from '@/components/statement-body';
import { getWorkingFirm, requireProfile } from '@/lib/auth';
import { getEntryForm } from '@/lib/masters/registry';
import { showPaise } from '@/lib/money';
import { createClient } from '@/lib/supabase/server';
import { lastMonth, salaryPeriod } from '@/lib/wages';
import { loadNames, showDate, todayInIndia } from '../../entries/data';
import { loadChoices } from '../../masters/options';
import { loadAccounts, loadPeople } from '../../bankbook/data';
import { postBetween } from '../actions';
import { Stat } from '../../party/shared';
import { linked, loadFirms, loadLinks, mayBill, type FirmRow } from '../data';

/** The running account of the working firm with another of our firms, a month at a time. */
export default async function FirmPairPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ month?: string }> }) {
  const profile = await requireProfile('owner', 'office');
  const [{ id }, asked, working, t] = await Promise.all([params, searchParams, getWorkingFirm(), getTranslations()]);
  if (!working) return <p className="empty">{t('party.noFirm')}</p>;
  const { firm } = working;
  const db = await createClient();
  const [firms, links] = await Promise.all([loadFirms(db), loadLinks(db)]);
  const them = firms.find((f) => f.id === id);
  // Two firms with no link either way (Setup → Firms) have no account together.
  if (!them || them.id === firm.id || !linked(links, firm.id, id)) notFound();

  const today = todayInIndia();
  const thisMonth = today.slice(0, 7);
  // Opens on every transaction, like a party's ledger; a month narrows it.
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(asked.month ?? '') ? asked.month! : null;
  const { from, to } = month ? salaryPeriod({ month }, today) : { from: null, to: today };
  const account = () => db.from('firm_rows').select('*').eq('firm_id', firm.id).eq('counter_firm_id', id);
  // ponytail: the whole account is read at once (its totals need every line); page it if a pair ever passes 1000 lines.
  // Adding needs both firms, as it lands in both books.
  const both = working.firms.some((f) => f.id === id);
  const bill = getEntryForm('client-bill')!.fields;
  const [{ data, error }, names, people, theirs, accounts, choices, { data: machines }] = await Promise.all([
    account().order('position').returns<FirmRow[]>(),
    loadNames(db),
    both ? loadPeople(db, firm.id) : null,
    both ? loadPeople(db, id) : null,
    both ? loadAccounts(db) : [],
    both ? loadChoices(db, bill, { working, t }) : {} as Awaited<ReturnType<typeof loadChoices>>,
    both ? db.from('machines').select('name').eq('is_active', true).order('name') : { data: [] as { name: string }[] },
  ]);
  if (error) loadFailed(error);
  const all = (data ?? []).map((r) => ({ ...r, amount: Number(r.amount_paise), balance: Number(r.balance_paise) }));
  // The very first entry is the account's opening balance (owner decision 2026-12-10, as on the Ledger): it shows as
  // Opening Balance on its date, whatever the period, never as a row of its own.
  const first = all[0];
  const rows = (from ? all.filter((r) => r.entry_date >= from && r.entry_date <= to) : all).filter((r) => r !== first);
  const before = from ? all.filter((r) => r.entry_date < from).at(-1) : undefined;
  const start = before ? before.balance : first && first.entry_date <= to ? first.amount : 0;
  const given = rows.reduce((s, r) => s + Math.max(r.amount, 0), 0);
  const got = rows.reduce((s, r) => s + Math.max(-r.amount, 0), 0);
  const now = all.at(-1)?.balance ?? 0;

  // Laid out like a party's page when they bill us, like a client's when we bill them (Setup → Firms: who bills whom);
  // billing both ways, by which way the account stands now. Above zero they owe us.
  const theyBill = mayBill(links, id, firm.id);
  const weBill = mayBill(links, firm.id, id);
  const asParty = theyBill && (!weBill || now < 0);
  const opened = all.filter((r) => r.entry_type === 'opening').reduce((s, r) => s + r.amount, 0);
  const out = all.filter((r) => r.entry_type !== 'opening');
  const allGiven = out.reduce((s, r) => s + Math.max(r.amount, 0), 0) + Math.max(opened, 0);
  const allGot = out.reduce((s, r) => s + Math.max(-r.amount, 0), 0) + Math.max(-opened, 0);
  // Party: what they billed (or gave) us, less what we paid; client: what we billed, less what came back.
  const figures = asParty ? { total: allGot, paid: allGiven, left: -now } : { total: allGiven, paid: allGot, left: now };
  const side = asParty ? 'party' : 'client';
  const words = (due: number) => (due === 0 ? t('between.settled') : `${t('between.owes', { debtor: due > 0 ? them.name : firm.name, creditor: due > 0 ? firm.name : them.name })} ${showPaise(Math.abs(due))}`);
  // The same in a narrow PDF column: the amount, and which way it goes.
  const dueText = (due: number) => (due === 0 ? showPaise(0) : `${showPaise(Math.abs(due))} ${t(due > 0 ? 'between.toGet' : 'between.toPay').replace(' ', '\u00a0')}`);
  const tone = (due: number) => (due > 0 ? ' plus' : due < 0 ? ' minus' : '');
  const monthChip = (m: string | null, label: string) => <Link href={`/between/${id}${m ? `?month=${m}` : ''}`} className={`chip${m === month ? ' on' : ''}`}>{label}</Link>;
  const of = (firmId: string) => accounts.filter((a) => a.firm_id === firmId && a.is_active);
  const kindOf = (r: FirmRow) => t(r.entry_type === 'vendor_payment' ? 'between.paidParty' : `entryTypes.${r.entry_type}.title`);
  const bitsOf = (r: FirmRow) => [r.party_id && names.parties.get(r.party_id), r.site_id && names.sites.get(r.site_id), r.money_account_id && names.accounts.get(r.money_account_id), r.entry_type !== 'opening' && r.reference]
    .filter((bit): bit is string => Boolean(bit));
  const closing = start + given - got;
  const startsOn = showDate(from ?? first?.entry_date ?? today);
  const endsOn = showDate(to < today ? to : today);
  const pdfTone = (due: number) => (due > 0 ? 'plus' as const : due < 0 ? 'minus' as const : undefined);
  const pdf: LedgerPdfData = {
    firm: firm.name,
    title: t('between.pairTitle', { firm: them.name }),
    details: [],
    period: month ? t('ledger.period', { from: startsOn, to: endsOn }) : t('ledger.allEntries', { to: endsOn }),
    printedOn: t('ledger.printedOn', { date: showDate(today) }),
    summary: [
      { label: t('ledger.openingBalance'), value: dueText(start), tone: pdfTone(start) },
      { label: t('between.givenTo', { firm: them.name }), value: showPaise(given) },
      { label: t('between.gotFrom', { firm: them.name }), value: showPaise(got) },
      { label: t('ledger.closingBalance'), value: dueText(closing), tone: pdfTone(closing) },
    ],
    words: words(closing),
    wordsTone: pdfTone(closing),
    head: { date: t('ledger.date'), particulars: t('between.what'), ref: t('party.entry'), debit: t('between.givenTo', { firm: them.name }), credit: t('between.gotFrom', { firm: them.name }), balance: t('bankbook.balance') },
    opening: { date: startsOn, title: t('ledger.openingBalance'), debit: '', credit: '', balance: dueText(start) },
    rows: rows.map((r) => ({
      date: showDate(r.entry_date),
      title: r.entry_type === 'opening' ? t('ledger.openingBalance') : kindOf(r),
      detail: [...bitsOf(r), r.entry_type !== 'opening' && r.narration].filter(Boolean).join(' · ') || undefined,
      ref: r.serial,
      debit: r.amount > 0 ? showPaise(r.amount) : '',
      credit: r.amount < 0 ? showPaise(-r.amount) : '',
      balance: dueText(r.balance),
    })),
    empty: t(month ? 'between.noneInMonth' : 'between.noneYet'),
    closing: { date: endsOn, title: t('ledger.closingBalance'), debit: showPaise(given), credit: showPaise(got), balance: dueText(closing) },
    pageLabel: t('pdf.page', { page: '{page}', pages: '{pages}' }),
  };
  // Between these two, only the firm that owns the machines gives them on rent.
  const owner = them.runs_labour ? id : firms.find((f) => f.id === firm.id)?.runs_labour ? firm.id : null;
  const rentTo = owner && mayBill(links, owner, owner === id ? firm.id : id) ? (owner === id ? firm.id : id) : null;

  return (
    <>
      <CollapsiblePageHeader
        back={{ href: asParty ? '/' : '/clients', label: t(asParty ? 'nav.parties' : 'nav.clients') }}
        title={them.name}
        subtitle={<>{t('between.ourFirmOf', { firm: firm.name })} <span className="pill common small-pill">{t('between.ourFirm')}</span></>}
        actions={<>
          <Link href={`/ledger?of=firm:${id}`} className="btn ghost small">{t('nav.ledger')}</Link>
          {both && profile.role === 'owner' && <Link href={`/between/${id}/opening`} className="btn ghost small">{t('bankbook.buttons.opening')}</Link>}
          {both && rentTo && <Link href="/labour/supplied" className="btn ghost small">{t('between.labourSupplied')}</Link>}
          <LedgerShare data={pdf} fileName={`${t('between.pairTitle', { firm: them.name })} - ${firm.name}${month ? ` ${month}` : ''}`} />
        </>}
        bar={<>
          <span className="cph-figure"><span className="cph-figure-label">{t(figures.left < 0 ? `${side}.statuses.extra` : `${side}.balance`)}</span> <b className={figures.left < 0 ? 'done' : asParty && figures.left > 0 ? 'owe' : undefined} data-cph-to="balance">{showPaise(Math.abs(figures.left))}</b></span>
          {both && (() => {
            const popup = { us: { id: firm.id, name: firm.name, accounts: of(firm.id), parties: people!.out }, them: { id, name: them.name, accounts: of(id), parties: theirs!.out },
              sites: choices.sites ?? [], gstRates: choices.gstRates ?? [], tdsRates: choices.tdsRates ?? [], machines: (machines ?? []).map((m) => m.name as string),
              rentTo, bills: { theyBilled: theyBill, weBilled: weBill }, today, save: postBetween.bind(null, firm.id, id) };
            const billKind = asParty ? 'theyBilled' as const : 'weBilled' as const;
            return (
              <div className="quick-add no-print"><div className="quick-buttons">
                {(asParty ? theyBill : weBill) && <FirmPopup {...popup} only={billKind} button={{ label: `＋ ${t('quick.addBill')}`, icon: 'more', className: 'btn big navy' }} />}
                <FirmPopup {...popup} only={asParty ? 'gave' : 'took'} left={Math.max(figures.left, 0)}
                  button={{ label: t(asParty ? 'party.receive.button' : 'client.receive.button'), icon: asParty ? 'payOut' : 'receive' }} />
                <FirmPopup {...popup} button={{ label: t('between.more'), icon: 'more', className: 'btn big ghost' }} />
              </div></div>
            );
          })()}
        </>}
      >
        {/* As on a party's or client's page: total, less paid or received, is what is left. */}
        <div className="calc three" aria-label={t('party.summary')}>
          <Stat label={t(asParty ? 'party.total' : 'client.total')} value={showPaise(figures.total)} />
          <span className="op" aria-hidden="true">−</span>
          <Stat label={t(asParty ? 'party.paid' : 'client.received')} value={showPaise(figures.paid)} tone="done" />
          <span className="op" aria-hidden="true">=</span>
          {figures.left < 0
            ? <Stat label={t(`${side}.statuses.extra`)} value={showPaise(-figures.left)} tone="done" morph="balance" />
            : <Stat label={t(`${side}.balance`)} value={showPaise(figures.left)} tone={figures.left > 0 ? (asParty ? 'owe' : 'due') : 'done'} morph="balance" />}
        </div>
        {!both && <p className="hint no-print">{t('between.needBoth', { firm: them.name })}</p>}

        <div className="card report-bar salary-bar no-print">
          <nav className="filters" aria-label={t('salary.month')}>
            {monthChip(null, t('ledger.allTransactions'))}
            {monthChip(thisMonth, t('salary.thisMonth'))}
            {monthChip(lastMonth(thisMonth), t('salary.lastMonth'))}
          </nav>
          <AutoForm action={`/between/${id}`} className="date-filter">
            <label className="muted" htmlFor="between-month">{t('salary.month')}</label>
            <input key={month} id="between-month" type="month" name="month" defaultValue={month ?? ''} max={thisMonth} required />
          </AutoForm>
        </div>
      </CollapsiblePageHeader>

      <div className="card table-wrap flush">
        <table className="ledger statement">
          <thead>
            <tr>
              <th>{t('ledger.date')}</th>
              <th>{t('between.what')}</th>
              <th>{t('party.entry')}</th>
              <th className="num">{t('between.givenTo', { firm: them.name })}</th>
              <th className="num">{t('between.gotFrom', { firm: them.name })}</th>
              <th className="num">{t('bankbook.balance')}</th>
            </tr>
          </thead>
          <StatementBody
            opening={
              <tr><td className="nowrap">{startsOn}</td><td><strong>{t('ledger.openingBalance')}</strong></td><td /><td /><td />
                <td className={`num strong${tone(start)}`}>{words(start)}</td></tr>
            }
            rows={rows.length === 0 ? [<tr key="none"><td colSpan={6} className="muted">{t(month ? 'between.noneInMonth' : 'between.noneYet')}</td></tr>] : rows.map((r) => (
              <tr key={r.entry_id}>
                <td className="nowrap">{showDate(r.entry_date)}</td>
                <td className="particulars">
                  <strong>{r.entry_type === 'opening' ? t('ledger.openingBalance') : kindOf(r)}</strong>
                  {bitsOf(r).map((bit, i) => <span key={i} className="muted"> · {bit}</span>)}
                  {r.narration && r.entry_type !== 'opening' && <span className="ledger-note">{r.narration}</span>}
                </td>
                <td className="nowrap"><ListLink href={`/entries/${r.entry_id}`} className="serial underline">{r.serial}</ListLink></td>
                <td className="num">{r.amount > 0 ? showPaise(r.amount) : ''}</td>
                <td className="num">{r.amount < 0 ? showPaise(-r.amount) : ''}</td>
                <td className={`num${tone(r.balance)}`}>{words(r.balance)}</td>
              </tr>
            ))}
            closing={<tr>
              <td className="nowrap">{endsOn}</td>
              <td colSpan={2}><strong>{t('ledger.closingBalance')}</strong></td>
              <td className="num">{showPaise(given)}</td>
              <td className="num">{showPaise(got)}</td>
              <td className={`num strong${tone(closing)}`}>{words(closing)}</td>
            </tr>} />
        </table>
      </div>
      <p className="muted ledger-printed">{t('ledger.printedOn', { date: showDate(today) })}</p>
    </>
  );
}
