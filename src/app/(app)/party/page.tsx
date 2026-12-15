import { ListLink as Link } from '@/components/list-link';
import { CollapsiblePageHeader } from '@/components/collapsible-page-header';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { EntrySheet } from '@/components/entry-sheet';
import { ListLink } from '@/components/list-link';
import { QuickAdd } from '@/components/quick-add';
import { ReceiveMoney } from '@/components/receive-money';
import { BillSheet } from '@/components/bill-sheet';
import { Tabs } from '@/components/tabs';
import { getWorkingFirm, requireProfile } from '@/lib/auth';
import { partyFigures } from '@/lib/ledger/party';
import { getEntryForm } from '@/lib/masters/registry';
import { showPaise } from '@/lib/money';
import { createClient } from '@/lib/supabase/server';
import { loadFailed } from '@/lib/errors';
import { loadChoices } from '../masters/options';
import { postPartyEntry, postPartyRows } from '../entries/actions';
import { loadNames, showDate, todayInIndia } from '../entries/data';
import { sheetColumns } from '../entries/sheet/columns';
import { BalanceCell, MoneyCell, Stat, StatusPill } from './shared';
import { Icon } from '@/components/icons';

interface PartyRow {
  entry_id: string;
  serial: string;
  entry_type: 'opening' | 'vendor_bill' | 'vendor_payment';
  entry_date: string;
  reference: string;
  narration: string;
  status: 'verified' | 'unverified';
  amount_paise: number | string;
  site_id: string | null;
  money_account_id: string | null;
}

type Slug = 'vendor-bill' | 'pay-vendor';
/** Sheet columns in the workbook's order. Bills are typed in the pop-up, with their GST and TDS. */
const PAY_COLUMNS = ['entry_date', 'amount', 'from_account_id', 'reference', 'narration'];
/** The pop-ups' questions: the bill's details, then what it comes to. */
const BILL_QUICK = ['bill_no', 'entry_date', 'site_id', 'amount', 'gst_rate', 'tds_rate', 'narration'];
const fieldsOf = (slug: Slug, names: string[]) => names.map((name) => getEntryForm(slug)!.fields.find((f) => f.name === name)!);
/** Sheet headings worded like the tables above them (party.* keys). */
const LABELS: Record<string, string> = {
  amount: 'amount', narration: 'remarks', from_account_id: 'paidFrom', reference: 'reference',
};

/** One party's page in the working firm, like a vendor sheet of the outstanding workbook. ?id= */
export default async function PartyPage({ searchParams }: { searchParams: Promise<{ id?: string; tab?: string }> }) {
  const profile = await requireProfile('owner', 'office');
  const { id = '', tab = 'bills' } = await searchParams;
  const [working, t] = await Promise.all([getWorkingFirm(), getTranslations()]);
  if (!working) return <p className="empty">{t('party.noFirm')}</p>;
  const { firm } = working;
  const db = await createClient();
  const billFields = fieldsOf('vendor-bill', BILL_QUICK);
  const payFields = fieldsOf('pay-vendor', PAY_COLUMNS);
  // The party is looked up alongside its entries rather than before them: one trip to the database, not two.
  const [{ data: party }, { data }, gst, names, choices] = await Promise.all([
    db.from('parties').select('id, name, gst_number').eq('id', id).maybeSingle(),
    db.from('party_rows').select('*').eq('firm_id', firm.id).eq('party_id', id)
      .order('entry_date').order('serial').returns<PartyRow[]>(),
    db.from('gst_rows').select('entry_id, gst_paise').eq('firm_id', firm.id).eq('party_id', id),
    loadNames(db),
    loadChoices(db, [...billFields, ...payFields], { working, t }),
  ]);
  if (!party) notFound();
  // Without its GST a bill would show the wrong amount, so a failed read is never shown as no GST.
  if (gst.error) throw loadFailed(gst.error);
  const gstOf = new Map(gst.data.map((r) => [r.entry_id as string, Number(r.gst_paise)]));
  const gstTotal = [...gstOf.values()].reduce((s, x) => s + x, 0);
  // Each bill's TDS, so the bill shows what it came to, the TDS kept back, and what is left to pay the party.
  const { data: tdsRows } = await db.from('bill_tds').select('entry_id, rate_bp, tds_paise')
    .in('entry_id', (data ?? []).filter((r) => r.entry_type === 'vendor_bill').map((r) => r.entry_id));
  const tdsOf = new Map((tdsRows ?? []).map((r) => [r.entry_id as string, { rate: Number(r.rate_bp), paise: Number(r.tds_paise) }]));
  const rows = (data ?? []).map((r) => ({ ...r, amount: Number(r.amount_paise) }));
  const sumOf = (type: PartyRow['entry_type']) => rows.filter((r) => r.entry_type === type).reduce((s, r) => s + r.amount, 0);
  const bills = rows.filter((r) => r.entry_type === 'vendor_bill');
  // The opening balance is listed as the first bill, so the bills add up to the total outstanding.
  const billRows = [...rows.filter((r) => r.entry_type === 'opening'), ...bills];
  const payments = rows.filter((r) => r.entry_type === 'vendor_payment');
  const opening = rows.find((r) => r.entry_type === 'opening');
  const f = partyFigures({
    opening_paise: sumOf('opening'), bills_paise: sumOf('vendor_bill'), paid_paise: sumOf('vendor_payment'),
    last_payment: payments.at(-1)?.entry_date ?? null,
  });

  // Balance after each payment, in date order: everything owed up to that day, less everything paid.
  const balanceAfter = new Map<string, number>();
  let running = 0;
  const isPay = (r: { entry_type: string }) => Number(r.entry_type === 'vendor_payment');
  for (const r of [...rows].sort((a, b) => a.entry_date.localeCompare(b.entry_date) || isPay(a) - isPay(b))) {
    running += isPay(r) ? -r.amount : r.amount;
    if (isPay(r)) balanceAfter.set(r.entry_id, running);
  }

  const tdsTotal = [...tdsOf.values()].reduce((s, x) => s + x.paise, 0);
  const lastBill = bills.at(-1);
  const lastFrom = payments.at(-1)?.money_account_id;
  const columns = (slug: Slug, fields: typeof billFields, dateKey: string) =>
    sheetColumns(slug, fields, choices, t).map((c) => ({
      ...c, label: t(`party.${c.name === 'entry_date' ? dateKey : LABELS[c.name] ?? c.name}`),
    }));
  const entryLink = (r: PartyRow) => (
    <>
      <ListLink href={`/entries/${r.entry_id}`} className="serial underline">{r.serial}</ListLink>
    </>
  );
  // Without a site or a bank/cash account the sheet cannot save, so say where to add one.
  const missing = (source: 'sites' | 'moneyAccounts', slug: string, key: string) =>
    (choices[source] ?? []).length === 0 && (
      <p className="banner bad">
        {t(`party.${key}`)} <Link href={`/masters/${slug}`} className="underline">{t('party.goSetup')}</Link>
      </p>
    );

  return (
    <>
      <CollapsiblePageHeader
        back={{ href: '/', label: t('party.home') }}
        title={party.name}
        subtitle={<>
          {t('party.gst', { number: party.gst_number || t('party.noGst') })}
          {/* With no entries there is nothing to be settled, so no status either. */}
          {rows.length > 0 && <> <StatusPill status={f.status} t={t} /></>}
        </>}
        actions={<>
          <Link href={`/ledger?of=party:${party.id}`} className="btn ghost small">{t('nav.ledger')}</Link>
          {profile.role === 'owner' && <Link href={`/party/opening?id=${party.id}`} className="btn ghost small">{t('partyOpening.button')}</Link>}
        </>}
        bar={<>
          <span className="cph-figure"><span className="cph-figure-label">{t(f.balance < 0 ? 'party.statuses.extra' : 'party.balance')}</span> <b className={f.balance > 0 ? 'owe' : 'done'} data-cph-to="balance">{showPaise(f.balance)}</b></span>
          <QuickAdd
            name={party.name}
            bill={
              <BillSheet side="vendor" action={postPartyEntry.bind(null, 'vendor-bill', firm.id, party.id)} party={party.name}
                partyNote={party.gst_number ? t('vendorBill.gstin', { gstin: party.gst_number }) : undefined} firm={firm.name}
                choices={choices} today={todayInIndia()}
                defaults={{ site_id: lastBill?.site_id ?? '' }} />
            }
            pay={
              <ReceiveMoney side="party" name={party.name} firm={firm.name} total={f.total} received={f.paid} balance={f.balance}
                lastBill={lastBill?.amount} accounts={choices.moneyAccounts ?? []} lastAccount={lastFrom} today={todayInIndia()}
                save={postPartyRows.bind(null, 'pay-vendor', firm.id, party.id)} />
            }
          />
        </>}
      >
        <p className="lede">
          {opening
            ? t('party.openingAsOf', { firm: firm.name, date: showDate(opening.entry_date) })
            : t('party.noOpening', { firm: firm.name })}
        </p>

        {/* The workbook's summary block; new bills are counted inside the total outstanding. */}

        <div className="calc three" aria-label={t('party.summary')}>
          <Stat label={t('party.total')} value={showPaise(f.total)}
            note={t('party.includesOpening', { amount: showPaise(f.opening) })} />
          <span className="op" aria-hidden="true">−</span>
          <Stat label={t('party.paid')} value={showPaise(f.paid)} tone="done"
            note={f.lastPayment ? t('party.lastOn', { date: showDate(f.lastPayment) }) : t('party.nothingPaid')} />
          <span className="op" aria-hidden="true">=</span>
          {f.balance < 0
            ? <Stat label={t('party.statuses.extra')} value={showPaise(f.balance)} tone="done" note={t('party.extraNote')} morph="balance" />
            : <Stat label={t('party.balance')} value={showPaise(f.balance)} tone={f.balance > 0 ? 'owe' : 'done'} note={t(f.balance > 0 ? 'party.balanceNote' : 'party.nothingLeft')} morph="balance" />}
        </div>
      </CollapsiblePageHeader>


      <Tabs initial={tab} tabs={[
        { key: 'bills', label: t('party.billsTitle'), count: billRows.length, panel: (
          <>
            <p className="hint tab-hint">{t('party.billsHint')}</p>
            {billRows.length === 0 ? (
              <p className="card empty">{t('party.noBills')}</p>
            ) : (
              <div className="card table-wrap flush">
                <table className="ledger">
                  <thead>
                    <tr>
                      <th className="num">{t('party.sr')}</th>
                      <th>{t('party.billDate')}</th>
                      <th>{t('party.billNo')}</th>
                      <th className="num">{t('party.billAmount')}</th>
                      <th className="num">{t('party.gstAmount')}</th>
                      <th className="num">{t('party.tds')}</th>
                      <th className="num">{t('party.toPay')}</th>
                      <th>{t('party.site')}</th>
                      <th>{t('party.remarks')}</th>
                      <th>{t('party.entry')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {billRows.map((r, i) => (
                      <tr key={r.entry_id}>
                        <td className="num muted">{i + 1}</td>
                        <td className="nowrap">{showDate(r.entry_date)}</td>
                        <td>{r.entry_type === 'opening' ? <strong>{t('party.openingRow')}</strong> : r.reference}</td>
                        <MoneyCell paise={r.amount + (tdsOf.get(r.entry_id)?.paise ?? 0) - (gstOf.get(r.entry_id) ?? 0)} />
                        <MoneyCell paise={gstOf.get(r.entry_id) ?? 0} />
                        <td className="num">
                          {tdsOf.get(r.entry_id)?.paise ? (
                            <>{showPaise(tdsOf.get(r.entry_id)!.paise)} <span className="muted">({tdsOf.get(r.entry_id)!.rate / 100}%)</span></>
                          ) : <span className="muted">–</span>}
                        </td>
                        <MoneyCell paise={r.amount} strong />
                        <td>
                          {r.site_id ? names.sites.get(r.site_id) : ''}
                        </td>
                        <td>{r.narration}</td>
                        <td className="nowrap">{entryLink(r)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td /><td colSpan={2}>{t('party.total')}</td>
                      <MoneyCell paise={f.total + tdsTotal - gstTotal} /><MoneyCell paise={gstTotal} /><MoneyCell paise={tdsTotal} /><MoneyCell paise={f.total} strong />
                      <td colSpan={3} />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
            {missing('sites', 'sites', 'needSite')}
          </>
        ) },
        { key: 'payments', label: t('party.paymentsTitle'), count: payments.length, panel: (
          <>
            <p className="hint tab-hint">{t('party.paymentsHint')}</p>
            {payments.length === 0 ? (
              <p className="card empty">{t('party.noPayments')}</p>
            ) : (
              <div className="card table-wrap flush">
                <table className="ledger">
                  <thead>
                    <tr>
                      <th className="num">{t('party.sr')}</th>
                      <th>{t('party.payDate')}</th>
                      <th className="num">{t('party.amount')}</th>
                      <th>{t('party.paidFrom')}</th>
                      <th>{t('party.reference')}</th>
                      <th>{t('party.remarks')}</th>
                      <th className="num">{t('party.balanceAfter')}</th>
                      <th>{t('party.entry')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payments.map((r, i) => (
                      <tr key={r.entry_id}>
                        <td className="num muted">{i + 1}</td>
                        <td className="nowrap">{showDate(r.entry_date)}</td>
                        <MoneyCell paise={r.amount} />
                        <td>{r.money_account_id ? names.accounts.get(r.money_account_id) : ''}</td>
                        <td>{r.reference}</td>
                        <td>{r.narration}</td>
                        <BalanceCell paise={balanceAfter.get(r.entry_id)!} t={t} />
                        <td className="nowrap">{entryLink(r)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr><td /><td>{t('party.paid')}</td><MoneyCell paise={f.paid} /><td colSpan={5} /></tr>
                  </tfoot>
                </table>
              </div>
            )}
            <details className="add-rows">
              <summary className="btn ghost">▦ {t('party.addPayments')}</summary>
              {missing('moneyAccounts', 'money-accounts', 'needAccount')}
              <p className="hint">{t('party.addHint')}</p>
              <EntrySheet
                columns={columns('pay-vendor', payFields, 'payDate')}
                today={todayInIndia()}
                start={3}
                defaults={lastFrom ? { from_account_id: lastFrom } : {}}
                save={postPartyRows.bind(null, 'pay-vendor', firm.id, party.id)}
              />
            </details>
          </>
        ) },
      ]} />
    </>
  );
}
