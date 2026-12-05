import { ListLink as Link } from '@/components/list-link';
import { getTranslations } from 'next-intl/server';
import { Icon } from '@/components/icons';
import { ListLink } from '@/components/list-link';
import { MoneyPopup } from '@/components/money-popup';
import { PayList } from '@/components/pay-list';
import { getWorkingFirm, requireProfile } from '@/lib/auth';
import { showPaise } from '@/lib/money';
import { createClient } from '@/lib/supabase/server';
import { linked, loadDues, loadFirmLines, loadFirms, loadLinks } from '../between/data';
import { postMoney } from '../entries/actions';
import { showDate, todayInIndia } from '../entries/data';
import { labourFirm } from '../pay/data';
import { Stat } from '../party/shared';
import { loadAccounts, loadOtherDues, loadPayList, loadUnpaid } from './data';
import { loadLenders, pickable } from '../borrowed/data';
import { CollapsiblePageHeader } from '@/components/collapsible-page-header';
import { BarFigure } from '@/app/(app)/party/shared';

interface Also { name: string; note?: string; amount: number; href: string }

/** The Pay or Receive page of the working firm's bankbook: the full list, then whoever else is due, then anything else. */
export async function PayListPage({ side, account: asked }: { side: 'party' | 'client'; account?: string }) {
  const profile = await requireProfile('owner', 'office');
  const [working, t] = await Promise.all([getWorkingFirm(), getTranslations()]);
  if (!working) return <p className="empty">{t('party.noFirm')}</p>;
  const { firm } = working;
  const pay = side === 'party';
  const path = pay ? '/bankbook/pay' : '/bankbook/receive';
  const db = await createClient();
  const today = todayInIndia();
  // Our other firms this person also works in are known already, so their lines load alongside the rest, not after.
  const [everything, lists, dues, firms, labour, mine, unpaid, lenders, firmLines, links] = await Promise.all([
    loadAccounts(db), loadPayList(db, firm.id), loadDues(db), loadFirms(db),
    labourFirm(db), pay ? loadOtherDues(db, firm.id, today) : null, pay ? loadUnpaid(db) : [], loadLenders(db, firm.id),
    loadFirmLines(db, firm.id, working.firms.filter((f) => f.id !== firm.id), side), loadLinks(db),
  ]);
  const accounts = everything.filter((a) => a.firm_id === firm.id && a.is_active)
    .sort((a, b) => Number(b.kind === 'bank') - Number(a.kind === 'bank'));
  const account = accounts.find((a) => a.id === asked) ?? (accounts.length === 1 ? accounts[0] : undefined);
  // Paying another of our firms lands in both books, so it needs both firms; one this person has not is only shown below.
  // Only firms linked with this one (Setup → Firms: who bills whom).
  const others = firms.filter((f) => f.id !== firm.id && linked(links, firm.id, f.id));
  const both = others.filter((f) => working.firms.some((w) => w.id === f.id));
  const people = [...lists[side], ...firmLines.filter((p) => linked(links, firm.id, p.id))]
    .sort((a, b) => Math.max(b.left, 0) - Math.max(a.left, 0) || a.name.localeCompare(b.name))
    .map((p) => ({ ...p, last: p.last && showDate(p.last) }));
  const choices = (firmId: string) => everything.filter((a) => a.firm_id === firmId && a.is_active).map((a) => ({ id: a.id, name: a.name, kind: a.kind, balance: a.balance }));
  const due = people.reduce((s, p) => s + Math.max(p.left, 0), 0);
  const extra = people.filter((p) => !p.firm).reduce((s, p) => s + Math.max(-p.left, 0), 0);

  // On Pay the people and taxes, each paid on its own page as many at once.
  const unpaidSum = (kind: 'cost' | 'service') => unpaid.filter((u) => u.kind === kind && !u.onBill).reduce((s, u) => s + u.amount, 0);
  const also: Also[] = [
    ...(mine ? [
      { name: t('payList.also.salary'), note: t('payList.also.allFirms'), amount: mine.salary, href: '/salary/pay' },
      ...(labour?.id === firm.id ? [{ name: t('payList.also.labour'), amount: mine.wages, href: '/labour/pay' }, { name: t('payList.also.service'), amount: unpaidSum('service'), href: '/bankbook/unpaid' }] : []),
      { name: t('payList.also.costs'), note: t('payList.also.allSites'), amount: unpaidSum('cost'), href: '/bankbook/unpaid' },
      { name: t('payList.also.gst'), amount: mine.gst, href: '/gst' },
      { name: t('payList.also.tds'), amount: mine.tds, href: '/tds' },
      { name: t('payList.also.pf'), note: t('payList.also.allFirms'), amount: mine.pf, href: '/salary' },
      { name: t('payList.also.borrowed'), amount: lenders.reduce((s, l) => s + Math.max(l.left, 0), 0), href: '/borrowed' },
    ] : []),
    ...others.filter((f) => !both.includes(f)).map((f) => ({ name: f.name, amount: (dues.get(`${firm.id}/${f.id}`) ?? 0) * (pay ? -1 : 1), href: `/between/${f.id}` })),
  ].filter((a) => a.amount > 0);

  return (
    <>
      <CollapsiblePageHeader back={{ href: account ? `/bankbook/${account.id}` : '/bankbook', label: account?.name ?? t('nav.bankbook') }} title={t(`payList.${side}.title`, { firm: firm.name })}
        bar={<BarFigure label={t(`${side}.balance`)} value={showPaise(due)} tone={pay ? 'owe' : 'done'} to="due" />}>
        <p className="lede">{t(`payList.${side}.lede`)}</p>

        {accounts.length === 0 ? (
          <p className="banner bad">{t('party.needAccount')} <Link href="/masters/money-accounts" className="underline">{t('party.goSetup')}</Link></p>
        ) : (
          <nav className="filters" aria-label={t(pay ? 'party.paidFrom' : 'client.receivedIn')}>
            <span className="muted">{t(pay ? 'party.paidFrom' : 'client.receivedIn')}</span>
            {accounts.map((a) => (
              <Link key={a.id} href={`${path}?account=${a.id}`} replace className={`chip${a.id === account?.id ? ' on' : ''}`} aria-current={a.id === account?.id ? 'true' : undefined}>
                <Icon name={a.kind === 'bank' ? 'bank' : 'receive'} size={15} /> {a.name} · {showPaise(a.balance)}
              </Link>
            ))}
          </nav>
        )}

        <div className="stats">
          <Stat morph="due" label={t(`${side}.balance`)} value={showPaise(due)} tone={pay ? 'owe' : 'done'} />
          {extra > 0 && <Stat label={t(`${side}.statuses.extra`)} value={showPaise(pay ? -extra : extra)} tone={pay ? 'done' : 'owe'} />}
        </div>

      </CollapsiblePageHeader>
      <PayList key={account?.id ?? ''} side={side} firm={firm} people={people} account={account?.id} today={today}
        accounts={accounts.map((a) => ({ value: a.id, label: a.name, kind: a.kind, balance: a.balance }))}
        theirs={Object.fromEntries(both.map((f) => [f.id, choices(f.id)]))} />

      {also.length > 0 && (
        <section className="card table-wrap flush mt-6">
          <table className="ledger clickable">
            <thead><tr><th>{t(`payList.${side}.also`)}</th><th className="num">{t(`${side}.balance`)}</th></tr></thead>
            <tbody>
              {also.map((a) => (
                <tr key={a.href + a.name}>
                  <td><ListLink href={a.href} className="party-link">{a.name}</ListLink>{a.note && <span className="muted"> · {a.note}</span>}</td>
                  <td className={`num strong ${pay ? 'minus' : 'plus'}`}>{showPaise(a.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {account ? (
        <section className="mt-6">
          <p className="hint">{t(`payList.${side}.otherHint`)}</p>
          <MoneyPopup key={account.id} mode={pay ? 'out' : 'in'} listed firm={firm} account={account.id} owner={profile.role === 'owner'} today={today} save={postMoney}
            accounts={accounts} people={lists[side]} others={lists[pay ? 'client' : 'party']} lenders={pickable(lenders)} button={t(`payList.${side}.other`)} />
        </section>
      ) : accounts.length > 0 && <p className="hint mt-6">{t(`payList.${side}.pickFirst`)}</p>}
    </>
  );
}
