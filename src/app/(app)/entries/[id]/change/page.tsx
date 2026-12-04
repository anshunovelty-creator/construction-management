import { notFound, redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { BillSheet } from '@/components/bill-sheet';
import { Form } from '@/components/form';
import { Icon } from '@/components/icons';
import { ListLink as Link } from '@/components/list-link';
import { getWorkingFirm, requireSuperadmin } from '@/lib/auth';
import type { LineRow } from '@/lib/ledger/plain';
import { getEntryForm } from '@/lib/masters/registry';
import { createClient } from '@/lib/supabase/server';
import { loadChoices } from '../../../masters/options';
import { changeEntry } from '../../actions';
import { todayInIndia } from '../../data';

/** The entries the super-admin can change in Stage 1, and the form each was typed in (spec 2026-12-04, Part 2). */
const FORM_OF: Record<string, 'vendor-bill' | 'client-bill' | 'pay-vendor' | 'client-receipt'> = {
  vendor_bill: 'vendor-bill', client_bill: 'client-bill', vendor_payment: 'pay-vendor', client_receipt: 'client-receipt',
};

interface Entry {
  id: string; serial: string; entry_type: string; entry_date: string; firm_id: string | null; party_id: string | null;
  reference: string; narration: string;
}

/** Paise as a rupee box shows them ("1234.50"); empty for none. */
const rupees = (paise: number) => (paise === 0 ? '' : (paise / 100).toFixed(2).replace(/\.00$/, ''));

/** What the form was filled with, read back from the entry's own lines. */
function filledIn(entry: Entry, lines: LineRow[], tdsBp: number | null, sameFirm: boolean): Record<string, string> {
  const sum = (...accounts: string[]) => lines.filter((l) => accounts.includes(l.account)).reduce((s, l) => s + Number(l.amount_paise), 0);
  const site = lines.find((l) => l.site_id)?.site_id ?? '';
  const rate = (base: number, gst: number) => (base > 0 && gst > 0 ? String(Math.round((gst * 10000) / base)) : '');
  // A bank or cash belongs to one firm: moved to another firm, the account is picked afresh.
  const account = sameFirm ? (lines.find((l) => l.account === 'money')?.money_account_id ?? '') : '';
  const common = { entry_date: entry.entry_date, narration: entry.narration, tds_rate: tdsBp === null ? '' : String(tdsBp) };
  switch (entry.entry_type) {
    case 'vendor_bill': {
      const base = sum('site_cost', 'company_assets');
      return { ...common, vendor_id: entry.party_id ?? '', bill_no: entry.reference, site_id: site, amount: rupees(base), gst_rate: rate(base, sum('gst_input')) };
    }
    case 'client_bill': {
      const base = -sum('contract_income');
      return {
        ...common, client_id: entry.party_id ?? '', bill_no: entry.reference, site_id: site, amount: rupees(base),
        gst_rate: rate(base, -sum('gst_output')), retention: rupees(sum('retention_held')), security_deposit: rupees(sum('security_deposit_held')),
      };
    }
    case 'vendor_payment': {
      const charges = lines.filter((l) => l.account === 'firm_cost' && l.cost_head === 'bank_charges').reduce((s, l) => s + Number(l.amount_paise), 0);
      return { ...common, vendor_id: entry.party_id ?? '', from_account_id: account, amount: rupees(sum('vendor_payable')), charges: rupees(charges), reference: entry.reference };
    }
    default:
      return { ...common, client_id: entry.party_id ?? '', to_account_id: account, amount: rupees(-sum('client_receivable')), reference: entry.reference };
  }
}

/**
 * Change an entry (super-admin, owner decision 2026-12-04): its own form, filled in, in the firm picked at the top. Saving
 * posts the corrected entry and deletes the old one in one step. A bill typed in the wrong firm: pick the right firm, Save.
 */
export default async function ChangeEntryPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ firm?: string }>;
}) {
  const [{ id }, { firm: firmParam }] = await Promise.all([params, searchParams]);
  await requireSuperadmin();
  const db = await createClient();
  const [{ data: entry }, { data: lines }, { data: tds }, { data: status }, working, t] = await Promise.all([
    db.from('entries').select('id, serial, entry_type, entry_date, firm_id, party_id, reference, narration').eq('id', id).maybeSingle<Entry>(),
    db.from('entry_lines').select('*').eq('entry_id', id).order('line_no').returns<LineRow[]>(),
    db.from('bill_tds').select('rate_bp').eq('entry_id', id).maybeSingle<{ rate_bp: number }>(),
    db.from('entry_status').select('status').eq('entry_id', id).maybeSingle<{ status: string }>(),
    getWorkingFirm(),
    getTranslations(),
  ]);
  if (!entry) notFound();
  const slug = FORM_OF[entry.entry_type];
  const live = status?.status === 'unverified' || status?.status === 'verified';
  if (!slug || !live || !working) redirect(`/entries/${id}`);
  const firm = working.firms.find((f) => f.id === (firmParam ?? entry.firm_id)) ?? working.firm;
  const form = getEntryForm(slug)!;
  const choices = await loadChoices(db, form.fields, { working: { firms: working.firms, firm }, t });
  const defaults = filledIn(entry, lines ?? [], tds?.rate_bp ?? null, firm.id === entry.firm_id);
  const action = changeEntry.bind(null, id, slug, firm.id);
  const bill = slug === 'vendor-bill' || slug === 'client-bill';

  return (
    <>
      <p className="mb-2">
        <Link href={`/entries/${id}`} className="back"><Icon name="chevronLeft" size={16} /> {entry.serial}</Link>
      </p>
      <div className="form-layout">
        <section className={bill ? 'bill-page' : 'card'}>
          <h1>{t('entries.change.title', { serial: entry.serial })}</h1>
          <p className="lede">{t('entries.change.lede')}</p>
          <nav className="chips" aria-label={t('entries.change.firm')}>
            <span className="muted">{t('entries.change.firm')}</span>
            {working.firms.map((f) => (
              <Link key={f.id} href={`/entries/${id}/change?firm=${f.id}`} className={`chip${f.id === firm.id ? ' on' : ''}`}
                aria-current={f.id === firm.id ? 'page' : undefined}>{f.name}</Link>
            ))}
          </nav>
          {firm.id !== entry.firm_id && <p className="banner" role="status">{t('entries.change.moving', { firm: firm.name })}</p>}
          {bill ? (
            <BillSheet key={firm.id} side={slug === 'vendor-bill' ? 'vendor' : 'client'} action={action} firm={firm.name}
              choices={choices} today={todayInIndia()} defaults={defaults} confirmChange={entry.serial} />
          ) : (
            <Form key={firm.id} fields={form.fields} defaults={defaults} choices={choices} action={action}
              submitLabel={t('entries.change.save')} hintPrefix={`entryForms.${slug}.hints`} confirmChange={entry.serial} />
          )}
        </section>
        <aside className="why">
          <h2 className="section-title">{t('entries.whatHappens')}</h2>
          <p>{t('entries.change.what', { serial: entry.serial })}</p>
        </aside>
      </div>
    </>
  );
}
