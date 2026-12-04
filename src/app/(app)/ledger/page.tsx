import { Suspense } from 'react';
import { getTranslations } from 'next-intl/server';
import { ListLink } from '@/components/list-link';
import { SearchSelect } from '@/components/search-select';
import { getWorkingFirm, requireProfile } from '@/lib/auth';
import { buildStatement } from '@/lib/ledger/statement';
import { showPaise, roundOffSmall } from '@/lib/money';
import { createClient } from '@/lib/supabase/server';
import { loadNames, showDate, todayInIndia } from '../entries/data';
import { PrintButton } from '@/components/print-button';
import { CollapsiblePageHeader } from '@/components/collapsible-page-header';
import { LedgerShare, type LedgerPdfData } from '@/components/ledger-share';
import { Icon } from '@/components/icons';
import { ListLink as Link } from '@/components/list-link';
import { EntryMenu } from '@/components/entry-menu';
import { CHANGEABLE } from '@/lib/delete';

interface Line {
  entry_id: string;
  serial: string;
  entry_type: string;
  date: string;
  status: string;
  reference: string;
  /** Where the money went or came from, already named: a site, an account, a party, items. */
  detail: string[];
  narration: string;
  debit: number;
  credit: number;
  common?: boolean;
}

/** Columns every ledger view shares. */
interface ViewRow {
  entry_id: string; serial: string; entry_type: string; entry_date: string; status: string; reference: string; narration: string;
}
type VendorRow = ViewRow & { amount_paise: string | number; site_id: string | null; money_account_id: string | null; item_names: string | null };
type ClientRow = ViewRow & {
  receivable_paise: string | number; gross_paise: string | number; gst_paise: string | number; site_id: string | null; money_account_id: string | null;
};
type SiteRow = ViewRow & { cost_paise: string | number; billed_paise: string | number; firm_id: string | null; party_id: string | null; item_names: string | null };

const base = (r: ViewRow) => ({
  entry_id: r.entry_id, serial: r.serial, entry_type: r.entry_type, date: r.entry_date, status: r.status, reference: r.reference, narration: r.narration,
});
const named = (...bits: (string | null | undefined)[]) => bits.filter((b): b is string => !!b);

const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** The first and last day of the month `shift` months from the one `date` falls in. */
function monthOf(date: string, shift = 0): { from: string; to: string } {
  const first = new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1 + shift, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0));
  return { from: first.toISOString().slice(0, 10), to: last.toISOString().slice(0, 10) };
}

/**
 * One vendor's, client's or site's statement in the working firm, laid out like a bank statement (owner decision
 * 2026-11-28, replacing the Tally-style month): a heading, the period's opening, totals and closing, then one row per
 * transaction with the balance after it. Every transaction unless dates are given. Only the statement is printed.
 * ?of=party:<id> or site:<id>, &from, &to.
 */
export default async function LedgerPage({ searchParams }: { searchParams: Promise<{ of?: string; from?: string; to?: string }> }) {
  const { is_superadmin: superadmin } = await requireProfile('owner', 'office');
  const params = await searchParams;
  const of = params.of ?? '';
  // Every transaction, like a full statement, unless dates are given.
  const from = DATE.test(params.from ?? '') ? params.from! : '';
  const to = DATE.test(params.to ?? '') ? params.to! : '';
  const [kind, id = ''] = of.split(':');
  const [working, t] = await Promise.all([getWorkingFirm(), getTranslations()]);
  if (!working) return <p className="empty">{t('party.noFirm')}</p>;
  const { firm } = working;
  const db = await createClient();
  // The names the statement needs start loading now; the picker shows as soon as the party and site lists come,
  // and the statement fills in below it (streamed) when its rows come.
  const names = loadNames(db);
  const [{ data: parties }, { data: sites }] = await Promise.all([
    db.from('parties').select('id, name, kind').in('kind', ['vendor', 'client']).order('name'),
    db.from('sites').select('id, name').order('name'),
  ]);
  const party = kind === 'party' ? (parties ?? []).find((p) => p.id === id) : undefined;
  const site = kind === 'site' ? (sites ?? []).find((s) => s.id === id) : undefined;
  const subject = party?.name ?? site?.name;
  const monthLink = (shift: number) => {
    const m = monthOf(from || todayInIndia(), shift);
    return `/ledger?of=${encodeURIComponent(of)}&from=${m.from}&to=${m.to}`;
  };
  const fileName = subject ? `${t('ledger.titleOf', { name: subject })} - ${firm.name}` : undefined;

  const ledgerFilters = (
    <form className="card ledger-filters no-print" method="get">
      <div className="field">
        <label htmlFor="ledger-of">{t('ledger.of')}</label>
        <SearchSelect id="ledger-of" name="of" defaultValue={of} required placeholder={t('ledger.pick')} options={[
          ...(parties ?? []).map((p) => ({ value: `party:${p.id}`, label: p.name, group: t(`ledger.groups.${p.kind as 'vendor' | 'client'}`) })),
          ...(sites ?? []).map((x) => ({ value: `site:${x.id}`, label: x.name, group: t('ledger.groups.site') })),
        ]} />
      </div>
      <div className="field">
        <label htmlFor="ledger-from">{t('ledger.from')}</label>
        <input id="ledger-from" type="date" name="from" defaultValue={from} />
      </div>
      <div className="field">
        <label htmlFor="ledger-to">{t('ledger.to')}</label>
        <input id="ledger-to" type="date" name="to" defaultValue={to} />
      </div>
      <button type="submit" className="btn">{t('ledger.show')}</button>
      {of && (
        <div className="day-picker">
          {(from || to) && <Link href={`/ledger?of=${encodeURIComponent(of)}`} className="btn ghost">{t('ledger.allTransactions')}</Link>}
          <Link href={monthLink(-1)} className="btn ghost" aria-label={t('ledger.prevMonth')}><Icon name="chevronLeft" /> {t('ledger.prevMonth')}</Link>
          <Link href={monthLink(1)} className="btn ghost" aria-label={t('ledger.nextMonth')}>{t('ledger.nextMonth')} <Icon name="chevronRight" /></Link>
        </div>
      )}
    </form>
  );

  return (
    <>
      {/* With a party, client or site picked, the header folds as the statement scrolls; its bar keeps whose ledger
          and which dates in sight, with the month arrows. */}
      {subject ? (
        <CollapsiblePageHeader className="no-print"
          title={t('ledger.titleOf', { name: subject })}
          short={subject}
          subtitle={firm.name}
          actions={<PrintButton label={t('ledger.print')} title={fileName} />}
          bar={<>
            <span className="cph-context"><b>{from || to ? `${from ? showDate(from) : '…'} – ${to ? showDate(to) : '…'}` : t('ledger.allTransactions')}</b></span>
            <Link href={monthLink(-1)} className="btn ghost small" aria-label={t('ledger.prevMonth')}><Icon name="chevronLeft" size={16} /></Link>
            <Link href={monthLink(1)} className="btn ghost small" aria-label={t('ledger.nextMonth')}><Icon name="chevronRight" size={16} /></Link>
          </>}
        >
          {ledgerFilters}
        </CollapsiblePageHeader>
      ) : (
        <CollapsiblePageHeader className="no-print" title={t('ledger.title')}>
          {ledgerFilters}
        </CollapsiblePageHeader>
      )}

      {!subject ? (
        <p className="card empty">{of ? t('ledger.notFound') : t('ledger.hint')}</p>
      ) : (
        <Suspense key={`${of}/${from}/${to}`} fallback={<div className="skeleton" role="status" aria-label={t('common.loading')}><span className="sk sk-table" /></div>}>
          <Statement firm={firm} id={id} party={party} site={site} subject={subject} from={from} to={to} names={names} superadmin={superadmin} />
        </Suspense>
      )}
    </>
  );
}

/** The statement itself: its rows, opening, totals and closing. Streamed in under the picker. */
async function Statement({ firm, id, party, site, subject, from, to, names: loading, superadmin }: {
  superadmin: boolean;
  firm: { id: string; name: string };
  id: string;
  party?: { kind: string };
  site?: { id: string };
  subject: string;
  from: string;
  to: string;
  names: ReturnType<typeof loadNames>;
}) {
  const [db, names, t] = await Promise.all([createClient(), loading, getTranslations()]);
  let rows: Line[] = [];
  if (party?.kind === 'vendor') {
    const { data, error } = await db.from('party_rows').select('*').eq('firm_id', firm.id).eq('party_id', id)
      .order('entry_date').order('serial').returns<VendorRow[]>();
    if (error) throw new Error(error.message);
    rows = (data ?? []).map((r) => {
      const amount = Number(r.amount_paise);
      const paid = r.entry_type === 'vendor_payment';
      return {
        ...base(r),
        detail: named(r.site_id && names.sites.get(r.site_id), r.money_account_id && names.accounts.get(r.money_account_id), r.item_names),
        // From our books: a bill is owed to the vendor (credit), a payment clears it (debit).
        debit: paid ? amount : 0,
        credit: paid ? 0 : amount,
      };
    });
  } else if (party?.kind === 'client') {
    const { data, error } = await db.from('client_rows').select('*').eq('firm_id', firm.id).eq('party_id', id)
      .order('entry_date').order('serial').returns<ClientRow[]>();
    if (error) throw new Error(error.message);
    rows = (data ?? []).map((r) => {
      const due = Number(r.receivable_paise);
      // client_rows' gross includes GST.
      const gst = Number(r.gst_paise);
      const gross = Number(r.gross_paise) - gst;
      return {
        ...base(r),
        detail: named(
          r.site_id && names.sites.get(r.site_id),
          r.money_account_id && names.accounts.get(r.money_account_id),
          r.entry_type === 'client_bill'
            ? [
              t('ledger.bill.gross', { amount: showPaise(gross) }),
              gst > 0 && t('ledger.bill.gst', { amount: showPaise(gst) }),
              gross + gst > due && t('ledger.bill.cut', { amount: showPaise(gross + gst - due) }),
            ].filter(Boolean).join(' ')
            : null,
        ),
        // A bill (net of what the client cut) is owed to us (debit); money received clears it (credit).
        debit: Math.max(due, 0),
        credit: Math.max(-due, 0),
      };
    });
  } else if (site) {
    // Costs paid from owner or supervisor cash belong to no firm; they are this site's too, marked "common".
    const { data, error } = await db.from('site_rows').select('*').eq('site_id', id).or(`firm_id.eq.${firm.id},firm_id.is.null`)
      .order('entry_date').order('serial').returns<SiteRow[]>();
    if (error) throw new Error(error.message);
    rows = (data ?? []).map((r) => ({
      ...base(r),
      detail: named(r.party_id && names.parties.get(r.party_id), r.item_names),
      debit: Number(r.cost_paise),
      credit: Number(r.billed_paise),
      common: r.firm_id === null,
    }));
  }

  const s = buildStatement(rows, from, to);
  const side = party?.kind ?? 'site';
  const drCr = (paise: number) => (paise === 0 ? showPaise(0) : `${showPaise(Math.abs(paise))} ${paise > 0 ? t('ledger.dr') : t('ledger.cr')}`);
  // Dr/Cr alone does not say who owes whom, so a vendor's or client's balance also says it in words and colour.
  // In both, a debit balance is money we get: extra paid to a vendor, or what a client still owes.
  const balanceCell = (exact: number, paise = side === 'site' ? exact : roundOffSmall(exact)) => (side === 'site' || paise === 0 ? drCr(paise) : (
    <span className={paise > 0 ? 'plus' : 'minus'}>
      {side === 'vendor' && paise > 0 && '-'}{drCr(paise)}
      <span className="balance-word">{t(`ledger.balanceWord.${side}.${paise > 0 ? 'dr' : 'cr'}`)}</span>
    </span>
  ));
  // Green when the balance comes to us, red when it goes from us.
  const closing = side === 'site' ? s.closing : roundOffSmall(s.closing);
  const closingGood = side === 'site' ? closing <= 0 : closing >= 0;
  const closingWords = closing === 0
    ? t('ledger.settled')
    : t(`ledger.closing.${side}.${closing > 0 ? 'dr' : 'cr'}`, { firm: firm.name, name: subject ?? '', amount: showPaise(Math.abs(closing)) });
  const period = from || to
    ? t('ledger.period', { from: from ? showDate(from) : t('ledger.start'), to: showDate(to || todayInIndia()) })
    : t('ledger.allEntries', { to: showDate(todayInIndia()) });

  // The same statement for the shared PDF: every figure and word as on the page, balances in plain text.
  const balanceText = (exact: number, paise = side === 'site' ? exact : roundOffSmall(exact)) => (side === 'site' || paise === 0 ? drCr(paise)
    : `${side === 'vendor' && paise > 0 ? '-' : ''}${drCr(paise)} ${t(`ledger.balanceWord.${side}.${paise > 0 ? 'dr' : 'cr'}`)}`);
  const tone = closingGood ? 'plus' as const : 'minus' as const;
  const pdf: LedgerPdfData = {
    firm: firm.name,
    title: t('ledger.statementOf', { name: subject }),
    details: [],
    period,
    printedOn: t('ledger.printedOn', { date: showDate(todayInIndia()) }),
    summary: [
      { label: t('ledger.openingBalance'), value: balanceText(s.opening) },
      { label: t(`ledger.debit.${side}`), value: showPaise(s.debit) },
      { label: t(`ledger.credit.${side}`), value: showPaise(s.credit) },
      { label: t('ledger.closingBalance'), value: balanceText(s.closing), tone },
    ],
    words: closingWords,
    wordsTone: tone,
    head: { date: t('ledger.date'), particulars: t('ledger.particulars'), ref: t('ledger.billNo'), debit: t(`ledger.debit.${side}`), credit: t(`ledger.credit.${side}`), balance: t('ledger.balance') },
    opening: { date: from ? showDate(from) : '', title: t('ledger.openingBalance'), debit: '', credit: '', balance: balanceText(s.opening) },
    rows: s.lines.map((r) => ({
      date: showDate(r.date),
      title: `${t(`entryTypes.${r.entry_type}.title`)}${r.common ? ` (${t('ledger.common')})` : ''}`,
      detail: [...r.detail, r.narration].filter(Boolean).join(' · ') || undefined,
      ref: r.reference || r.serial,
      debit: r.debit ? showPaise(r.debit) : '',
      credit: r.credit ? showPaise(r.credit) : '',
      balance: balanceText(r.balance),
    })),
    empty: t('ledger.none'),
    closing: { date: showDate(to || todayInIndia()), title: t('ledger.closingBalance'), debit: showPaise(s.debit), credit: showPaise(s.credit), balance: balanceText(s.closing) },
    pageLabel: t('pdf.page', { page: '{page}', pages: '{pages}' }),
  };
  const fileName = `${t('ledger.titleOf', { name: subject })} - ${firm.name}${from || to ? ` ${from || ''} to ${to || todayInIndia()}` : ''}`;

  return (
        <article className="ledger-paper">
          <header className="paper-head">
            <div>
              <p className="ledger-firm">{firm.name}</p>
              <h2>{t('ledger.statementOf', { name: subject })}</h2>
              <p className="muted">{period}</p>
            </div>
            <div className="slip-period">
              <p className="muted ledger-printed">{t('ledger.printedOn', { date: showDate(todayInIndia()) })}</p>
              <LedgerShare data={pdf} fileName={fileName} />
            </div>
          </header>

          <dl className="paper-summary">
            <div><dt>{t('ledger.openingBalance')}</dt><dd>{balanceCell(s.opening)}</dd></div>
            <div><dt>{t(`ledger.debit.${side}`)}</dt><dd>{showPaise(s.debit)}</dd></div>
            <div><dt>{t(`ledger.credit.${side}`)}</dt><dd>{showPaise(s.credit)}</dd></div>
            <div className={closingGood ? 'plus' : 'minus'}><dt>{t('ledger.closingBalance')}</dt><dd>{balanceCell(s.closing)}</dd></div>
          </dl>
          <p className={`paper-words ${closingGood ? 'plus' : 'minus'}`}>{closingWords}</p>

          <div className="card table-wrap flush">
            <table className="ledger statement">
              <thead>
                <tr>
                  <th>{t('ledger.date')}</th>
                  <th>{t('ledger.particulars')}</th>
                  <th>{t('ledger.billNo')}</th>
                  <th className="num">{t(`ledger.debit.${side}`)}</th>
                  <th className="num">{t(`ledger.credit.${side}`)}</th>
                  <th className="num">{t('ledger.balance')}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="nowrap">{from ? showDate(from) : ''}</td>
                  <td><strong>{t('ledger.openingBalance')}</strong></td>
                  <td />
                  <td className="num" />
                  <td className="num" />
                  <td className="num strong">{balanceCell(s.opening)}</td>
                </tr>
                {s.lines.length === 0 && (
                  <tr><td colSpan={6} className="muted">{t('ledger.none')}</td></tr>
                )}
                {s.lines.map((r) => (
                  <tr key={r.entry_id}>
                    <td className="nowrap">{showDate(r.date)}</td>
                    <td className="particulars">
                      <strong>{t(`entryTypes.${r.entry_type}.title`)}</strong>
                      {r.common && <span className="pill small-pill">{t('ledger.common')}</span>}
                      {r.detail.length > 0 && <span className="muted"> · {r.detail.join(' · ')}</span>}
                      {r.narration && <span className="ledger-note">{r.narration}</span>}
                    </td>
                    {/* The bill (or cheque) number as typed; the app's own number when there is none. Opens the entry. */}
                    <td className="nowrap">
                      <ListLink href={`/entries/${r.entry_id}`} className="underline">
                        {r.reference || <span className="serial muted">{r.serial}</span>}
                      </ListLink>
                      {superadmin && <EntryMenu id={r.entry_id} serial={r.serial} changeable={CHANGEABLE.has(r.entry_type)} />}
                    </td>
                    <td className="num">{r.debit ? showPaise(r.debit) : ''}</td>
                    <td className="num">{r.credit ? showPaise(r.credit) : ''}</td>
                    <td className="num">{balanceCell(r.balance)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td className="nowrap">{showDate(to || todayInIndia())}</td>
                  <td colSpan={2}><strong>{t('ledger.closingBalance')}</strong></td>
                  <td className="num">{showPaise(s.debit)}</td>
                  <td className="num">{showPaise(s.credit)}</td>
                  <td className="num strong">{balanceCell(s.closing)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </article>
  );
}
