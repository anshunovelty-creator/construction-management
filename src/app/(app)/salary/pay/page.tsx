import { ListLink as Link } from '@/components/list-link';
import { getTranslations } from 'next-intl/server';
import { PayPeople } from '@/components/pay-people';
import { RowFilter } from '@/components/row-filter';
import { OtherFirm } from '@/components/other-firm';
import { getWorkingFirm, labourFirmElsewhere, requireProfile } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { salaryLedger } from '@/lib/wages';
import { todayInIndia } from '../../entries/data';
import { payPeople } from '../../pay/actions';
import { payAccounts } from '../../pay/data';
import { loadSalaryPeople, onTab, shownTabs, TAB_LABEL, TAB_PATH, type SalaryTab } from '../data';
import { CollapsiblePageHeader } from '@/components/collapsible-page-header';

/** Pays salaries or advances to many people at once, as one line in one account's bankbook. ?kind=worker for the skill workers, ?kind=operator for the AJAX machine operators. */
export default async function PaySalaryPage({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const profile = await requireProfile('owner', 'office');
  const [working, t, asked] = await Promise.all([getWorkingFirm(), getTranslations(), searchParams]);
  if (!working) return <p className="empty">{t('party.noFirm')}</p>;
  const kind: SalaryTab = asked.kind === 'worker' || asked.kind === 'operator' ? asked.kind : 'staff';
  // Operators are paid from the money of the firm that runs the machines.
  if (kind === 'operator' && !working.firm.runs_labour) return <OtherFirm firm={(await labourFirmElsewhere()) ?? ''} />;
  const db = await createClient();
  const today = todayInIndia();
  const [people, accounts] = await Promise.all([loadSalaryPeople(db, today), payAccounts(db, profile.role, working.firm.id)]);
  const rows = people.filter((p) => onTab(p, kind)).map((p) => ({
    // What is due now: a fixed salary counts to the end of last month (see salaryCountsUntil), as on the Salary page.
    id: p.id, name: p.name, left: salaryLedger(p.person).filter((m) => m.month <= today.slice(0, 7)).at(-1)?.balance ?? 0, active: p.is_active,
  })).filter((r) => r.active || r.left !== 0);

  return (
    <>
      <CollapsiblePageHeader back={{ href: TAB_PATH[kind], label: t('salary.title') }} title={t('pay.salaryTitle', { firm: working.firm.name })}
        bar={rows.length > 0 && <RowFilter table="pay-people" label={t('labour.search')} placeholder={t('labour.searchHint')} none={t('labour.searchNone')} />}>
        <p className="lede">{t('pay.lede')}</p>
        <nav className="subnav" aria-label={t('salary.title')}>
          {shownTabs(Boolean(working.firm.runs_labour)).map((k) => <Link key={k} href={`/salary/pay?kind=${k}`} className="nav-link" aria-current={k === kind ? 'page' : undefined}>{t(TAB_LABEL[k])}</Link>)}
        </nav>
      </CollapsiblePageHeader>
      <PayPeople key={kind} rows={rows} accounts={accounts} today={today} save={payPeople.bind(null, 'salary')} />
    </>
  );
}
