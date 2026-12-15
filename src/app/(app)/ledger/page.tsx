import { loadFailed } from '@/lib/errors';
import { Suspense } from 'react';
import { getTranslations } from 'next-intl/server';
import { ListLink } from '@/components/list-link';
import { SearchSelect } from '@/components/search-select';
import { getWorkingFirm, requireProfile } from '@/lib/auth';
import { buildStatement } from '@/lib/ledger/statement';
import { StatementBody } from '@/components/statement-body';
import { base, clientLines, named, vendorLines, type ClientRow, type LedgerLine as Line, type SiteRow, type VendorRow } from '@/lib/ledger/party-lines';
import { showPaise, roundOffSmall } from '@/lib/money';
import { createClient } from '@/lib/supabase/server';
import { loadNames, showDate, todayInIndia } from '../entries/data';
import { CollapsiblePageHeader } from '@/components/collapsible-page-header';
import { LedgerShare, type LedgerPdfData } from '@/components/ledger-share';
import { Icon } from '@/components/icons';
import { ListLink as Link } from '@/components/list-link';
import { EntryMenu } from '@/components/entry-menu';
import { CHANGEABLE } from '@/lib/delete';
import { linked, loadFirms, loadLinks, mayBill, type FirmRow } from '../between/data';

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
 * ?of=party:<id>, site:<id> or firm:<id> (another of our firms), &from, &to.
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
  const [{ data: parties }, { data: sites }, allFirms, links] = await Promise.all([
    db.from('parties').select('id, name, kind').in('kind', ['vendor', 'client']).order('name'),
    db.from('sites').select('id, name').order('name'),
    loadFirms(db),
    loadLinks(db),
  ]);
  // Our other firms with an account with this one (Setup → Firms: who bills whom).
  const firms = allFirms.filter((f) => f.id !== firm.id && linked(links, firm.id, f.id));
  const party = kind === 'party' ? (parties ?? []).find((p) => p.id === id) : undefined;
  const site = kind === 'site' ? (sites ?? []).find((s) => s.id === id) : undefined;
  const other = kind === 'firm' ? firms.find((f) => f.id === id) : undefined;
  const subject = party?.name ?? site?.name ?? other?.name;
  // A firm that bills us reads like a vendor; one we bill, like a client.
  const side = (party?.kind ?? (other ? (mayBill(links, other.id, firm.id) && !mayBill(links, firm.id, other.id) ? 'vendor' : 'client') : 'site')) as 'vendor' | 'client' | 'site';
  const monthLink = (shift: number) => {
    const m = monthOf(from || todayInIndia(), shift);
    return `/ledger?of=${encodeURIComponent(of)}&from=${m.from}&to=${m.to}`;
  };
  // Loaded once: shown under the picker, and shared from the header, where the buttons stay in sight.
  const loading = subject ? statement({ firm, id, side, other: Boolean(other), site, subject, from, to, names, superadmin }) : null;
  loading?.catch(() => {}); // it is awaited (and its error shown) where it is drawn

  const ledgerFilters = (
    <form className="card ledger-filters no-print" method="get">
      <div className="field">
        <label htmlFor="ledger-of">{t('ledger.of')}</label>
        <SearchSelect id="ledger-of" name="of" defaultValue={of} required placeholder={t('ledger.pick')} options={[
          ...(parties ?? []).map((p) => ({ value: `party:${p.id}`, label: p.name, group: t(`ledger.groups.${p.kind as 'vendor' | 'client'}`) })),
          ...(sites ?? []).map((x) => ({ value: `site:${x.id}`, label: x.name, group: t('ledger.groups.site') })),
          ...firms.map((f) => ({ value: `firm:${f.id}`, label: f.name, group: t('ledger.groups.firm') })),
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
          actions={<span><Suspense key={`${of}/${from}/${to}`} fallback={null}><Share of={loading!} /></Suspense></span>}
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
          <Paper of={loading!} />
        </Suspense>
      )}
    </>
  );
}

type Loaded = ReturnType<typeof statement>;
const Paper = async ({ of }: { of: Loaded }) => (await of).paper;
const Share = async ({ of }: { of: Loaded }) => { const { pdf, fileName } = await of; return <LedgerShare data={pdf} fileName={fileName} />; };

/** The statement itself: its rows, opening, totals and closing, on the page and as its PDF. Streamed in under the picker. */
async function statement({ firm, id, side, other, site, subject, from, to, names: loading, superadmin }: {
  superadmin: boolean;
  firm: { id: string; name: string };
  id: string;
  side: 'vendor' | 'client' | 'site';
  /** Another of our firms: its account with this one. */
  other: boolean;
  site?: { id: string };
  subject: string;
  from: string;
  to: string;
  names: ReturnType<typeof loadNames>;
}) {
  const [db, t] = await Promise.all([createClient(), getTranslations()]);
  // Each statement loads alongside the names it shows (2026-12-10; it waited for them before).
  const withNames = <T,>(query: PromiseLike<T>) => Promise.all([query, loading]);
  let rows: Line[] = [];
  if (other) {
    // The account between the two firms: above zero they owe us (debit), below zero we owe them (credit).
    const [{ data, error }, names] = await withNames(db.from('firm_rows').select('*').eq('firm_id', firm.id).eq('counter_firm_id', id)
      .order('position').returns<FirmRow[]>());
    if (error) loadFailed(error);
    rows = (data ?? []).map((r) => {
      const amount = Number(r.amount_paise);
      return {
        ...base({ ...r, status: 'verified' }),
        detail: named(r.party_id && names.parties.get(r.party_id), r.site_id && names.sites.get(r.site_id), r.money_account_id && names.accounts.get(r.money_account_id)),
        debit: Math.max(amount, 0),
        credit: Math.max(-amount, 0),
      };
    });
  } else if (side === 'vendor') {
    const [{ data, error }, names] = await withNames(db.from('party_rows').select('*').eq('firm_id', firm.id).eq('party_id', id)
      .order('entry_date').order('serial').returns<VendorRow[]>());
    if (error) loadFailed(error);
    rows = vendorLines(data ?? [], names);
  } else if (side === 'client') {
    const [{ data, error }, names] = await withNames(db.from('client_rows').select('*').eq('firm_id', firm.id).eq('party_id', id)
      .order('entry_date').order('serial').returns<ClientRow[]>());
    if (error) loadFailed(error);
    rows = clientLines(data ?? [], names, t);
  } else if (site) {
    // Costs paid from owner or supervisor cash belong to no firm; they are this site's too, marked "common".
    const [{ data, error }, names] = await withNames(db.from('site_rows').select('*').eq('site_id', id).or(`firm_id.eq.${firm.id},firm_id.is.null`)
      .order('entry_date').order('serial').returns<SiteRow[]>());
    if (error) loadFailed(error);
    rows = (data ?? []).map((r) => ({
      ...base(r),
      detail: named(r.party_id && names.parties.get(r.party_id), r.item_names),
      debit: Number(r.cost_paise),
      credit: Number(r.billed_paise),
      common: r.firm_id === null,
    }));
  }

  // A party's, client's or other firm's first entry is its opening balance (owner decision 2026-12-10); a site's is not.
  const s = buildStatement(rows, from, to, { firstIsOpening: side !== 'site' });
  const openingOn = from ? showDate(from) : s.openingDate ? showDate(s.openingDate) : '';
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
    opening: { date: openingOn, title: t('ledger.openingBalance'), debit: '', credit: '', balance: balanceText(s.opening) },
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

  const paper = (
        <article className="ledger-paper">
          <header className="paper-head">
            <div>
              <p className="ledger-firm">{firm.name}</p>
              <h2>{t('ledger.statementOf', { name: subject })}</h2>
              <p className="muted">{period}</p>
            </div>
            <p className="muted ledger-printed">{t('ledger.printedOn', { date: showDate(todayInIndia()) })}</p>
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
              <StatementBody
                opening={<tr>
                  <td className="nowrap">{openingOn}</td>
                  <td><strong>{t('ledger.openingBalance')}</strong></td>
                  <td />
                  <td className="num" />
                  <td className="num" />
                  <td className="num strong">{balanceCell(s.opening)}</td>
                </tr>}
                rows={s.lines.length === 0 ? [<tr key="none"><td colSpan={6} className="muted">{t('ledger.none')}</td></tr>] : s.lines.map((r) => (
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
                closing={<tr>
                  <td className="nowrap">{showDate(to || todayInIndia())}</td>
                  <td colSpan={2}><strong>{t('ledger.closingBalance')}</strong></td>
                  <td className="num">{showPaise(s.debit)}</td>
                  <td className="num">{showPaise(s.credit)}</td>
                  <td className="num strong">{balanceCell(s.closing)}</td>
                </tr>} />
            </table>
          </div>
        </article>
  );
  return { paper, pdf, fileName };
}
