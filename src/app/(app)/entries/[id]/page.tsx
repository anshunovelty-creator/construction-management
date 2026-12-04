import { ListLink as Link } from '@/components/list-link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { requireProfile } from '@/lib/auth';
import { lineLabel, type LineRow } from '@/lib/ledger/plain';
import { showPaise } from '@/lib/money';
import { createClient } from '@/lib/supabase/server';
import { MoneyPopup } from '@/components/money-popup';
import { loadAccounts, loadPeople } from '../../bankbook/data';
import { loadLenders, pickable } from '../../borrowed/data';
import { cancelEntry, sortOut } from '../actions';
import { loadNames, showDate, showMoment, todayInIndia } from '../data';
import { BackLink } from '@/components/back-link';
import { Icon } from '@/components/icons';
import { DeleteBox } from '@/components/delete-box';
import { CHANGEABLE } from '@/lib/delete';

interface Entry {
  id: string;
  serial: string;
  entry_type: string;
  entry_date: string;
  firm_id: string | null;
  party_id: string | null;
  reference: string;
  narration: string;
  reverses_entry_id: string | null;
  created_by: string;
  created_at: string;
}

interface BillTdsRow {
  rate_bp: number;
  section: string;
  tds_paise: number | string;
}

interface BillItemRow {
  line_no: number;
  quantity: number | string;
  rate_paise: number | string;
  gst_bp: number;
  amount_paise: number | string;
  gst_paise: number | string;
  material: { name: string } | null;
}

export default async function EntryPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string; error?: string }>;
}) {
  const [{ id }, { saved, error }] = await Promise.all([params, searchParams]);
  const db = await createClient();
  // Everything is asked for by the id in the link, so it all loads in one go (the rules still show each person only theirs).
  const [profile, { data: entry }, { data: lines }, { data: items }, { data: tds }, { data: status }, { data: events }, { data: reversal }, { count: ticks }, names, t] = await Promise.all([
    requireProfile(),
    db.from('entries').select('*').eq('id', id).maybeSingle<Entry>(),
    db.from('entry_lines').select('*').eq('entry_id', id).order('line_no').returns<LineRow[]>(),
    db.from('bill_items').select('line_no, quantity, rate_paise, gst_bp, amount_paise, gst_paise, material:materials(name)')
      .eq('entry_id', id).order('line_no').returns<BillItemRow[]>(),
    db.from('bill_tds').select('rate_bp, section, tds_paise').eq('entry_id', id).maybeSingle<BillTdsRow>(),
    db.from('entry_status').select('status').eq('entry_id', id).maybeSingle<{ status: string }>(),
    db.from('entry_events').select('kind, actor, reason, created_at').eq('entry_id', id).order('id'),
    db.from('entries').select('id, serial').eq('reverses_entry_id', id).maybeSingle(),
    db.from('bank_ticks').select('entry_id', { count: 'exact', head: true }).eq('entry_id', id),
    loadNames(db),
    getTranslations(),
  ]);
  if (!entry) notFound();
  const total = (lines ?? []).reduce((sum, l) => sum + Number(l.amount_paise), 0);
  const state = status?.status ?? 'unverified';
  // Entries are no longer checked. Ones checked before that stay owner-only to cancel (the database enforces it too).
  const canCancel = state === 'unverified' || (state === 'verified' && profile.role === 'owner');
  const date = showDate(entry.entry_date);
  // Every firm whose books the entry is in (an entry between our firms is in two).
  const firmNames = [...new Set((lines ?? []).map((l) => l.firm_id).filter(Boolean))].map((f) => names.firms.get(f!) ?? '?').join(', ');
  const money = (lines ?? []).find((l) => l.account === 'money');
  // Money not yet known is sorted out here: the entry that takes its place keeps the account, amount and date.
  const office = profile.role === 'owner' || profile.role === 'office';
  const toSort = office && canCancel && entry.entry_type === 'not_yet_known' && entry.firm_id && money?.money_account_id
    ? { firm: entry.firm_id, account: money.money_account_id, amount: Number(money.amount_paise) } : null;
  const [accounts, people, lenders] = toSort ? await Promise.all([loadAccounts(db), loadPeople(db, toSort.firm), loadLenders(db, toSort.firm)]) : [[], null, []];

  return (
    <>
      <p className="mb-2">
        <BackLink fallback="/entries" label={t('common.back')} />
      </p>
      {saved && (
        <p className="banner" role="status">
          <Icon name="check" /> {t('entries.saved', { serial: entry.serial })}
        </p>
      )}
      {error && (
        <p className="banner bad" role="alert">
          {t.has(`errors.${error}`) ? t(`errors.${error}`) : error}
        </p>
      )}
      <article className="card story-card">
        <div className="meta">
          <span>
            {t('entries.serial')} <b className="serial">{entry.serial}</b>
          </span>
          <span>{date}</span>
          <span>
            {t('entries.typedBy')} <b>{names.people.get(entry.created_by) ?? '?'}</b> · {showMoment(entry.created_at)}
          </span>
          {(state === 'cancelled' || state === 'reversal') && <span className={`pill ${state}`}>{t(`entries.status.${state}`)}</span>}
        </div>
        <h1>{t(`entryTypes.${entry.entry_type}.title`)}</h1>
        {(entry.narration || entry.party_id || entry.reference) && (
          <p className="story">
            {[
              entry.party_id && <b key="party">{names.parties.get(entry.party_id)}</b>,
              entry.narration,
              entry.reference && <span key="ref" className="muted">{t('entries.ref', { ref: entry.reference })}</span>,
            ]
              .filter(Boolean)
              .flatMap((part, i) => (i === 0 ? [part] : [' · ', part]))}
          </p>
        )}

        {items && items.length > 0 && (
          <BillItemsTable items={items} tds={tds} vendorBill={entry.entry_type === 'vendor_bill'} t={t} />
        )}

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('entries.line')}</th>
                <th className="num">+</th>
                <th className="num">−</th>
              </tr>
            </thead>
            <tbody>
              {(lines ?? []).map((line, i) => {
                const amount = Number(line.amount_paise);
                return (
                  <tr key={i}>
                    <td>{lineLabel(line, names, t)}</td>
                    <td className="num up">{amount > 0 ? showPaise(amount) : ''}</td>
                    <td className="num down">{amount < 0 ? showPaise(-amount) : ''}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td>{t('entries.together')}</td>
                <td className="num balanced" colSpan={2}>
                  {total === 0 ? t('entries.balanced') : showPaise(total)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        {reversal && (
          <p className="muted">
            {t('entries.cancelledBy')}{' '}
            <Link href={`/entries/${reversal.id}`} className="serial underline">{reversal.serial}</Link>
          </p>
        )}
        {entry.reverses_entry_id && (
          <p className="muted">
            <Link href={`/entries/${entry.reverses_entry_id}`} className="underline">{t('entries.seeOriginal')}</Link>
          </p>
        )}

        {toSort && (
          <div className="quick-buttons sort-out">
            <MoneyPopup mode={toSort.amount > 0 ? 'in' : 'out'} firm={{ id: toSort.firm, name: names.firms.get(toSort.firm) ?? '' }}
              account={toSort.account} accounts={accounts.filter((a) => a.firm_id === toSort.firm && a.is_active)}
              people={toSort.amount > 0 ? people!.in : people!.out} others={toSort.amount > 0 ? people!.out : people!.in} lenders={pickable(lenders)} owner={profile.role === 'owner'} today={todayInIndia()}
              fixed={{ paise: Math.abs(toSort.amount), date: entry.entry_date, note: entry.narration }} button={t('bankbook.buttons.sortOut')}
              save={sortOut.bind(null, id)} />
          </div>
        )}

        {/* Deleting is the super-admin's alone (owner decision 2026-12-04). Underneath, the exact opposite is posted on the
            same date, so the entry counts nowhere (GST, TDS, balances) and drops out of every list; the history stays. */}
        {profile.is_superadmin && (state === 'unverified' || state === 'verified') && CHANGEABLE.has(entry.entry_type) && (
          <p className="mt-6">
            <Link href={`/entries/${id}/change`} className="btn ghost"><Icon name="arrowRight" /> {t('entries.change.button')}</Link>
          </p>
        )}
        {profile.is_superadmin && (state === 'unverified' || state === 'verified') && (
          <DeleteBox action={cancelEntry.bind(null, id, null)} name={entry.serial}
            title={t('entries.deleteTitle')}
            warning={t('entries.deleteWarning', { serial: entry.serial, firms: firmNames })}
            reasonLabel={t('entries.reason')}
            typeLabel={t('entries.deleteType', { serial: entry.serial })}
            confirmLabel={t('entries.delete', { serial: entry.serial })}
            left={(ticks ?? 0) > 0 ? <p className="hint"><Icon name="check" /> {t('entries.tickedNote')}</p> : undefined} />
        )}

        {/* The entry's history: who typed it, then every change, each with who and when. Nothing is ever overwritten. */}
        <h2 className="section-title">{t('entries.history')}</h2>
        <ul className="events">
          <li>{t('entries.event.created', { who: names.people.get(entry.created_by) ?? '?' })} · {showMoment(entry.created_at)}</li>
          {(events ?? []).map((e, i) => (
            <li key={i}>
              {t(`entries.event.${e.kind}`, { who: names.people.get(e.actor) ?? '?' })} · {showMoment(e.created_at)}
              {e.reason && <> · “{e.reason}”</>}
            </li>
          ))}
        </ul>
      </article>
    </>
  );
}

/** A bill's lines as typed, and the three totals at its foot. */
function BillItemsTable({
  items,
  tds,
  vendorBill,
  t,
}: {
  items: BillItemRow[];
  tds: BillTdsRow | null;
  vendorBill: boolean;
  t: Awaited<ReturnType<typeof getTranslations>>;
}) {
  const rows = items.map((i) => ({ ...i, amount: Number(i.amount_paise), gst: Number(i.gst_paise) }));
  const base = rows.reduce((s, r) => s + r.amount, 0);
  const gst = rows.reduce((s, r) => s + r.gst, 0);
  const tdsAmount = tds ? Number(tds.tds_paise) : 0;
  return (
    <section>
      <h2 className="section-title">{t('items.title')}</h2>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th className="num">#</th>
              <th>{t('items.item')}</th>
              <th className="num">{t('items.qty')}</th>
              <th className="num">{t('items.rate')}</th>
              <th className="num">{t('items.amount')}</th>
              <th className="num">{t('items.gst')}</th>
              <th className="num">{t('items.gstAmount')}</th>
              <th className="num">{t('items.total')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.line_no}>
                <td className="num muted">{r.line_no}</td>
                <td>{r.material?.name}</td>
                <td className="num">{Number(r.quantity)}</td>
                <td className="num">{showPaise(Number(r.rate_paise))}</td>
                <td className="num">{showPaise(r.amount)}</td>
                <td className="num">{r.gst_bp / 100}%</td>
                <td className="num">{showPaise(r.gst)}</td>
                <td className="num"><b>{showPaise(r.amount + r.gst)}</b></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="bill-totals">
        <div><dt>{t('items.base')}</dt><dd>{showPaise(base)}</dd></div>
        <div><dt>{t('items.gstTotal')}</dt><dd>{showPaise(gst)}</dd></div>
        <div className="grand"><dt>{t('items.grand')}</dt><dd>{showPaise(base + gst)}</dd></div>
        {tds && (
          <div>
            <dt>{t('items.tds', { rate: String(tds.rate_bp / 100) })}{tds.section && ` · ${tds.section}`}</dt>
            <dd>−{showPaise(tdsAmount)}</dd>
          </div>
        )}
        {tds && vendorBill && (
          <div className="grand"><dt>{t('items.netVendor')}</dt><dd>{showPaise(base + gst - tdsAmount)}</dd></div>
        )}
      </dl>
    </section>
  );
}
