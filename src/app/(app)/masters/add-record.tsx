import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { AddPopup } from '@/components/add-popup';
import type { IconName } from '@/components/icons';
import { requireProfile } from '@/lib/auth';
import { getMaster, mayEdit, OPENING_FIELDS, openingFieldsFor } from '@/lib/masters/registry';
import { createClient } from '@/lib/supabase/server';
import { todayInIndia } from '../entries/data';
import { addRecord } from './actions';
import { loadChoices } from './options';

/** What each kind of record is, on the page that adds it. */
export type AddKind = 'vendor' | 'client' | 'lender' | 'bank' | 'staff' | 'operator' | 'worker' | 'skill';

const SLUG: Record<AddKind, string> = {
  vendor: 'parties', client: 'parties', lender: 'parties', bank: 'money-accounts', staff: 'workers', operator: 'workers', worker: 'workers', skill: 'workers',
};
/** Boxes a kind does not ask, beside the ones the page fixes. */
const SKIP: Partial<Record<AddKind, string[]>> = {
  lender: ['gst_number'],
  staff: ['skill_level', 'skill', 'left_on'],
  operator: ['skill_level', 'skill', 'left_on', 'site_id'],
  worker: ['pay_from', 'left_on'],
  // Salary → Skill: their pay per day is typed on the sheet, so the report's rate is not asked.
  skill: ['pay_from', 'left_on', 'rate_paise', 'site_id'],
};

type AddProps = { kind: AddKind; firmId?: string; defaults?: Record<string, string>; icon?: IconName };

/**
 * "+ Add" on its own page (owner decision 2026-12-07): the Setup form for one kind, its type fixed, a bank in the firm
 * being worked in, with an opening balance. Shown only to whoever Setup lets add it. The page does not wait for it
 * (2026-12-10): its pick lists start loading only once the page's own data is in, which held every such page back one
 * more trip to Supabase; the button shows a moment after the page.
 */
export function AddRecord(props: AddProps) {
  return <Suspense fallback={null}><AddButton {...props} /></Suspense>;
}

async function AddButton({ kind, firmId, defaults = {}, icon }: AddProps) {
  const profile = await requireProfile();
  const slug = SLUG[kind];
  const def = getMaster(slug, profile.role);
  if (!def || !mayEdit(def, profile.role) || (kind === 'bank' && !firmId)) return null;
  const preset: Record<string, string> = kind === 'bank' ? { kind: 'bank', firm_id: firmId! }
    : kind === 'operator' ? { kind: 'staff', is_operator: 'on' }
    // Staff and workers added on Salary are the owner's list, at what they are really paid (owner decision 2026-12-07,
    // workers 2026-12-08); a worker added on the daily report is the report's.
    : kind === 'staff' ? { kind, staff_list: 'salary' }
    : kind === 'skill' ? { kind: 'worker', staff_list: 'salary' }
    : kind === 'worker' ? { kind, staff_list: 'report' } : { kind };
  const hidden = new Set([...Object.keys(preset), 'kind', 'is_active', 'is_operator', 'staff_list', 'firm_id', ...(SKIP[kind] ?? [])]);
  const fields = [
    ...def.fields.filter((f) => !hidden.has(f.name)),
    ...(kind === 'bank' ? OPENING_FIELDS : openingFieldsFor(slug, preset.kind!, profile.role, preset.staff_list)),
  ];
  const [choices, t] = await Promise.all([loadChoices(await createClient(), fields), getTranslations()]);
  return (
    <AddPopup label={t(`addRecord.${kind}.button`)} title={t(`addRecord.${kind}.title`)} icon={icon} fields={fields} choices={choices}
      defaults={{ opening_side: 'left', opening_date: todayInIndia(), ...defaults }}
      hintPrefix={kind === 'bank' ? 'accountForm.hints' : `addRecord.${kind}.hints`}
      action={addRecord.bind(null, slug, preset)} />
  );
}
