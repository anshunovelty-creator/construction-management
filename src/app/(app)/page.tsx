import { ListLink as Link } from '@/components/list-link';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ListLink } from '@/components/list-link';
import { RowFilter } from '@/components/row-filter';
import { SearchSelect } from '@/components/search-select';
import { getWorkingFirm, requireProfile } from '@/lib/auth';
import { sumFigures } from '@/lib/ledger/party';
import { showPaise } from '@/lib/money';
import { createClient } from '@/lib/supabase/server';
import { firmsDue, loadDues } from './between/data';
import { OurFirms } from './between/our-firms';
import { showDate } from './entries/data';
import { loadFirmParties, MoneyCell, PercentBar, Stat, StatusPill } from './party/shared';
import { Icon } from '@/components/icons';
import { CollapsiblePageHeader } from '@/components/collapsible-page-header';
import { BarFigure } from '@/app/(app)/party/shared';
import { AddRecord } from '@/app/(app)/masters/add-record';

/** Home: every party the working firm owes, one line each, like the Index sheet of the outstanding workbook. */
export default async function PartyIndexPage() {
  const profile = await requireProfile();
  if (profile.role === 'supervisor') redirect('/overview');
  const [working, t] = await Promise.all([getWorkingFirm(), getTranslations()]);
  if (!working) return <p className="empty">{t('party.noFirm')}</p>;
  const { firm } = working;
  const db = await createClient();
  const [parties, { data: vendors }, dues] = await Promise.all([
    loadFirmParties(db, firm.id),
    db.from('parties').select('id, name').eq('kind', 'vendor').eq('is_active', true).order('name'),
    loadDues(db),
  ]);
  const sum = sumFigures(parties.map((p) => p.f));
  // What we owe our other firms counts in Remaining to pay too (owner decision 2026-11-30).
  const toFirms = firmsDue(dues, firm.id, 'party');
  // Parties with no entry in this firm yet are listed hidden: a search finds them, so the first bill can be added.
  const listed = new Set(parties.map((p) => p.id));
  const quiet = (vendors ?? []).filter((v) => !listed.has(v.id));

  return (
    <>
      <CollapsiblePageHeader title={t('party.indexTitle', { firm: firm.name })} short={t('nav.parties')}
        bar={parties.length > 0 && <>
          <BarFigure size="wide" label={t('party.total')} value={showPaise(sum.total)} to="total" />
          <BarFigure size="minor" label={t('party.paid')} value={showPaise(sum.paid)} tone="done" to="paid" />
          <BarFigure label={t('party.balance')} value={showPaise(sum.toPay + toFirms)} tone="owe" to="balance" />
          {sum.extra > 0 && <BarFigure size="wide" label={t('party.statuses.extra')} value={showPaise(-sum.extra)} tone="done" to="extra" />}
        </>}
        actions={<Link href="/dashboard" className="btn ghost">{t('nav.dashboard')} <Icon name="arrowRight" size={16} /></Link>}>
      <p className="lede">{t('party.indexLede')}</p>
      <div className="quick-add no-print"><div className="quick-buttons"><AddRecord kind="vendor" icon="parties" /></div></div>
      {parties.length > 0 && <div className="stats">
        <Stat morph="total" label={t('party.total')} value={showPaise(sum.total)} note={t('party.partyCount', { count: parties.length })} />
        <Stat morph="paid" label={t('party.paid')} value={showPaise(sum.paid)} note={t('party.percentNote', { percent: sum.percentPaid })} tone="done" />
        <Stat morph="balance" label={t('party.balance')} value={showPaise(sum.toPay + toFirms)} note={toFirms > 0 ? t('party.balanceNoteFirms', { amount: showPaise(toFirms) }) : t('party.balanceNote')} tone="owe" />
        {sum.extra > 0 && <Stat morph="extra" label={t('party.statuses.extra')} value={showPaise(-sum.extra)} note={t('party.extraNote')} tone="done" />}
      </div>}

      </CollapsiblePageHeader>
      {parties.length === 0 && <p className="card empty">{t('party.empty')}</p>}
      {parties.length + quiet.length > 0 && (
        <>

          <div className="toolbar">
            <RowFilter table="parties" label={t('party.search')} placeholder={t('party.searchHint')} none={t('party.searchNone')} />
            <p className="hint">{t('party.clickHint')}</p>
          </div>
          <div className="card table-wrap flush hide-when-empty">
            <table className="ledger clickable" id="parties">
              <thead>
                <tr>
                  <th className="num">{t('party.sr')}</th>
                  <th>{t('party.name')}</th>
                  <th className="num">{t('party.opening')}</th>
                  <th className="num">{t('party.total')}</th>
                  <th className="num">{t('party.paid')}</th>
                  <th className="num">{t('party.balance')}</th>
                  <th className="num">{t('party.statuses.extra')}</th>
                  <th className="num">{t('party.percentPaid')}</th>
                  <th>{t('party.status')}</th>
                  <th>{t('party.lastPayment')}</th>
                </tr>
              </thead>
              <tbody>
                {parties.map(({ id, name, f }, i) => (
                  <tr key={id} data-name={name}>
                    <td className="num muted">{i + 1}</td>
                    {/* The name's link stretches over the whole row, so a click anywhere opens the party. */}
                    <td><ListLink href={`/party?id=${id}`} className="party-link">{name}</ListLink></td>
                    <MoneyCell paise={f.opening} />
                    <MoneyCell paise={f.total} />
                    <MoneyCell paise={f.paid} />
                    <MoneyCell paise={Math.max(f.balance, 0)} strong tone="minus" />
                    <MoneyCell paise={Math.min(f.balance, 0)} strong tone="plus" />
                    <td><PercentBar percent={f.percentPaid} /></td>
                    <td><StatusPill status={f.status} t={t} /></td>
                    <td className="nowrap">{f.lastPayment ? showDate(f.lastPayment) : <span className="muted">–</span>}</td>
                  </tr>
                ))}
                {quiet.map(({ id, name }) => (
                  <tr key={id} data-name={name} data-quiet="" hidden>
                    <td className="num muted">–</td>
                    <td><ListLink href={`/party?id=${id}`} className="party-link">{name}</ListLink></td>
                    <td colSpan={8} className="muted">{t('party.noEntriesYet')}</td>
                  </tr>
                ))}
              </tbody>
              {parties.length > 0 && <tfoot>
                {toFirms > 0 && <tr>
                  <td />
                  <td>{t('between.ourFirms')}</td>
                  <td colSpan={3} />
                  <MoneyCell paise={toFirms} strong tone="minus" />
                  <td colSpan={4} />
                </tr>}
                <tr>
                  <td />
                  <td>{t('party.grandTotal')}</td>
                  <MoneyCell paise={sum.opening} />
                  <MoneyCell paise={sum.total} />
                  <MoneyCell paise={sum.paid} />
                  <MoneyCell paise={sum.toPay + toFirms} strong tone="minus" />
                  <MoneyCell paise={-sum.extra} strong tone="plus" />
                  <td className="num">{sum.percentPaid}%</td>
                  <td colSpan={2} />
                </tr>
              </tfoot>}
            </table>
          </div>
        </>
      )}

      <OurFirms db={db} firm={firm} side="party" />

      <form action="/party" className="open-other card">
        <label htmlFor="open-id">{t('party.openOther')}</label>
        <SearchSelect id="open-id" name="id" required options={(vendors ?? []).map((v) => ({ value: v.id, label: v.name }))} />
        <button type="submit" className="btn ghost">{t('party.open')} <Icon name="arrowRight" size={16} /></button>
        <p className="hint">
          {t('party.openOtherHint')}
        </p>
      </form>
    </>
  );
}
