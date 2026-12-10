'use server';

import { explainError } from '@/lib/explain-error';
import { revalidatePath, updateTag } from 'next/cache';
import { NAMES_TAG } from '@/app/(app)/entries/data';
import { redirect } from 'next/navigation';
import type { FormState } from '@/components/form';
import { quantityToMilli } from '@/lib/ledger/bill-items';
import { getWorkingFirm, requireProfile, requireSuperadmin } from '@/lib/auth';
import { postOpening, sideOf } from '../party/opening/data';
import { moneyAccountErrors, parseFields, submittedValues } from '@/lib/masters/parse';
import { getMaster, mayEdit, OPENING_FIELDS, openingFieldsFor } from '@/lib/masters/registry';
import { openingMoneyBalance } from '@/lib/ledger/posting/opening';
import { todayInIndia } from '../entries/data';
import { moveToBin, refusalQuery, type BinKind } from '@/lib/bin';
import { sameName, TYPE_TO_DELETE } from '@/lib/delete';
import { createClient } from '@/lib/supabase/server';
import type { MixLine, MixState } from './mixes/mix-form';

type Written = { fail: FormState } | { row: Record<string, unknown>; openingRefused?: string };

/**
 * Checks and saves a master row (id = null adds it) as the signed-in user, with a new bank or cash account's opening
 * balance. Setup and the pop-ups on each page both save through here, so they refuse the same things. Row level
 * security has the final say.
 */
async function writeMaster(slug: string, id: string | null, data: FormData): Promise<Written> {
  const profile = await requireProfile();
  const def = getMaster(slug, profile.role);
  if (!def || !mayEdit(def, profile.role)) return { fail: { errors: { _form: 'not_allowed' } } };

  const values = submittedValues(data);
  // A worker on Salary only has their pay per day typed on Salary → Skill: the report's rate is not theirs to ask.
  const salaryOnly = slug === 'workers' && data.get('kind') === 'worker' && data.get('staff_list') === 'salary';
  const parsed = parseFields(salaryOnly ? def.fields.map((f) => (f.name === 'rate_paise' ? { ...f, required: false } : f)) : def.fields, data);
  if (!parsed.ok) return { fail: { errors: parsed.errors, values } };
  const broken = slug === 'money-accounts' ? moneyAccountErrors(parsed.values) : null;
  if (broken) return { fail: { errors: broken, values } };

  // A new account's opening balance is checked before the account is added, so a wrong one leaves nothing behind.
  let opening: { amountPaise: number; asOf: string } | null = null;
  // One of our own firms is kept once, as a firm: its bills and payments go in the account between firms (owner decision 2026-11-27).
  if (slug === 'parties' && !id) {
    const { data: firms } = await (await createClient()).from('firms').select('name');
    if ((firms ?? []).some((f) => sameName(f.name as string, String(parsed.values.name ?? '')))) return { fail: { errors: { name: 'is_firm' }, values } };
  }

  if (slug === 'money-accounts' && !id) {
    const extra = parseFields(OPENING_FIELDS, data);
    if (!extra.ok) return { fail: { errors: extra.errors, values } };
    const asOf = (extra.values.opening_date as string | null) ?? todayInIndia();
    if (asOf > todayInIndia()) return { fail: { errors: { opening_date: 'future_date' }, values } };
    if (extra.values.opening_balance) {
      if (!parsed.values.firm_id) return { fail: { errors: { firm_id: 'account_needs_firm' }, values } };
      opening = { amountPaise: extra.values.opening_balance as number, asOf };
    }
  }

  // Staff switched off are asked the day they left, so their salary stops there and not at their last payment.
  if (slug === 'workers' && id && parsed.values.kind === 'staff' && parsed.values.is_active === false && !parsed.values.left_on) {
    return { fail: { errors: { left_on: 'left_on_needed' }, values } };
  }

  // Staff and workers are on the daily report, Salary, or both (left unset); a worker a supervisor adds is on the report
  // only, as Salary → Skill is the owner's list (owner decision 2026-12-08).
  if (slug === 'workers' && 'staff_list' in parsed.values && !parsed.values.staff_list) parsed.values.staff_list = 'both';
  if (slug === 'workers' && !id && profile.role === 'supervisor') parsed.values.staff_list = 'report';

  const db = await createClient();
  const { data: added, error } = id
    ? await db.from(def.table).update(parsed.values as Record<string, unknown>).eq('id', id).select('*').maybeSingle()
    : await db.from(def.table).insert(parsed.values as Record<string, unknown>).select('*').maybeSingle();
  if (error || !added) {
    const message = error?.message ?? '';
    if (message.includes('already has its cash account')) return { fail: { errors: { kind: 'one_cash' }, values } };
    if (message.includes('parties_operator_is_staff')) return { fail: { errors: { is_operator: 'operator_staff' }, values } };
    if (message.includes('parties_left_after_start')) return { fail: { errors: { left_on: 'left_before_start' }, values } };
    const duplicate = error?.code === '23505';
    return { fail: { errors: { _form: duplicate ? 'duplicate' : 'save_failed' }, detail: duplicate || !error ? undefined : await explainError(error), values } };
  }
  updateTag(NAMES_TAG); // a firm, party, site or account may have been added or renamed
  if (!opening) return { row: added };
  const { error: refused } = await db.rpc('app_post_entry', { p_entry: openingMoneyBalance({ account: { id: added.id, kind: added.kind, firmId: added.firm_id }, ...opening }) });
  return { row: added, openingRefused: refused ? await explainError(refused) : undefined };
}

/** Adds (id = null) or edits a master row on its Setup screen. */
export async function saveMaster(slug: string, id: string | null, _state: FormState, data: FormData): Promise<FormState> {
  const written = await writeMaster(slug, id, data);
  if ('fail' in written) return written.fail;
  const { row, openingRefused } = written;
  revalidatePath('/', 'layout');
  // The account is there; only its opening was refused (e.g. a closed month), so it is asked for again.
  if (openingRefused) redirect(`/bankbook/${row.id}/opening?error=${encodeURIComponent(openingRefused)}`);
  if (slug === 'money-accounts' && !id && row.is_active) redirect(`/bankbook/${row.id}`);
  redirect(`/masters/${slug}`);
}

/**
 * "+ Add" on a page (owner decision 2026-12-07): adds a party, client, lender, bank, staff member, operator or worker
 * without going to Setup, through the same checks, with what the page fixes (`preset`: the type, the working firm of a
 * bank) and its opening balance. A party's, client's or lender's opening is in the firm being worked in; a person's
 * counts from the month of its date. The record is saved first; if only its opening is refused, its opening page says why.
 */
export async function addRecord(slug: string, preset: Record<string, string>, _state: FormState, data: FormData): Promise<FormState> {
  const profile = await requireProfile();
  for (const [name, value] of Object.entries(preset)) data.set(name, value);
  data.set('is_active', 'on');
  const values = submittedValues(data);
  const kind = String(data.get('kind') ?? '');
  const asked = openingFieldsFor(slug, kind, profile.role, String(data.get('staff_list') ?? ''));
  let opening: { amountPaise: number; asOf: string } | null = null;
  if (asked.length) {
    const parsed = parseFields(asked, data);
    if (!parsed.ok) return { errors: parsed.errors, values };
    const amount = parsed.values.opening_amount as number | null;
    const asOf = (parsed.values.opening_date as string | null) ?? todayInIndia();
    if (amount && asOf > todayInIndia()) return { errors: { opening_date: 'future_date' }, values };
    if (amount) opening = { amountPaise: parsed.values.opening_side === 'extra' ? -amount : amount, asOf };
  }

  const written = await writeMaster(slug, null, data);
  if ('fail' in written) return written.fail;
  const { row } = written;
  let refused = written.openingRefused ? `/bankbook/${row.id}/opening?error=${encodeURIComponent(written.openingRefused)}` : '';
  if (opening) {
    const db = await createClient();
    if (slug === 'workers') {
      const { error } = await db.from('salary_openings')
        .insert({ party_id: row.id, month: `${opening.asOf.slice(0, 7)}-01`, amount_paise: opening.amountPaise, note: '' });
      if (error) refused = `/salary/${row.id}/opening?error=not_saved`;
    } else {
      const working = await getWorkingFirm();
      const error = working ? await postOpening(db, working.firm.id, sideOf(kind), String(row.id), opening.amountPaise, opening.asOf) : 'not_saved';
      if (error) refused = `/party/opening?id=${row.id}&error=${encodeURIComponent(error)}`;
    }
  }
  revalidatePath('/', 'layout');
  if (refused) redirect(refused);
  return { saved: String(row.name) };
}

/**
 * The owner deletes a Setup record (a wrong or demo one): it goes to the recycle bin for 30 days, and the change log
 * names who deleted it. Records still in use (entries, reports, accounts, staff access) are refused by the database;
 * the page says what uses them. Firms are never deleted: everything hangs off them.
 */
export async function deleteMaster(slug: string, id: string, data: FormData): Promise<void> {
  const def = getMaster(slug);
  await requireProfile('owner');
  if (!def || slug === 'firms') redirect(`/masters/${slug}/${id}?error=not_allowed`);
  if (TYPE_TO_DELETE.has(slug)) {
    const { data: row } = await (await createClient()).from(def.table).select('*').eq('id', id).maybeSingle();
    if (!row || !sameName(String(data.get('confirm') ?? ''), String(row.name ?? row.ref ?? row.code))) redirect(`/masters/${slug}/${id}?error=name`);
  }
  const refused = await moveToBin(slug as BinKind, id);
  if (refused) redirect(`/masters/${slug}/${id}?${refusalQuery(refused)}`);
  updateTag(NAMES_TAG);
  revalidatePath('/', 'layout');
  redirect(`/masters/${slug}?binned=1`);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Adds a material from the form being filled in (daily report, stock or assets arrived), so a material not on the list yet does
 * not mean a trip to Setup. Supervisors may add; changing materials stays in Setup.
 */
export async function addMaterial(name: string, unitId: string, kind: 'consumable' | 'asset' = 'consumable'):
  Promise<{ id: string; name: string } | { error: string }> {
  await requireProfile('owner', 'office', 'supervisor');
  const clean = name.trim().replace(/\s+/g, ' ');
  if (!clean) return { error: 'need_name' };
  if ((unitId && !UUID.test(unitId)) || (kind !== 'consumable' && kind !== 'asset')) return { error: 'save_failed' };
  const db = await createClient();
  const { data, error } = await db.from('materials').insert({ name: clean, unit_id: unitId || null, item_kind: kind }).select('id, name').single();
  if (error) return { error: error.code === '23505' ? 'duplicate' : 'save_failed' };
  revalidatePath('/', 'layout');
  return data;
}

/**
 * Adds (id = null) or changes a combination work (PCC, RCC, plaster…): its name, its unit, and how much of each
 * material 1 unit of it takes. Its materials are saved again whole. Owner, office and supervisors keep this list.
 */
export async function saveMix(id: string | null, _state: MixState, data: FormData): Promise<MixState> {
  await requireProfile('owner', 'office', 'supervisor');
  const name = String(data.get('name') ?? '').trim().replace(/\s+/g, ' ');
  const unitId = String(data.get('unit_id') ?? '');
  if (!name) return { error: 'need_name' };
  if (unitId && !UUID.test(unitId)) return { error: 'save_failed' };
  let lines: MixLine[];
  try {
    lines = JSON.parse(String(data.get('lines') ?? '[]')) as MixLine[];
    if (!Array.isArray(lines)) throw new Error();
  } catch {
    return { error: 'save_failed' };
  }
  const items: { material_id: string; quantity: number; position: number }[] = [];
  for (const [i, line] of lines.entries()) {
    const quantity = (line.quantity ?? '').trim();
    if (!line.materialId && !quantity) continue;
    if (!UUID.test(line.materialId ?? '')) return { error: 'pick_material', line: i };
    if (items.some((x) => x.material_id === line.materialId)) return { error: 'twice', line: i };
    try {
      items.push({ material_id: line.materialId, quantity: quantityToMilli(quantity) / 1000, position: items.length });
    } catch {
      return { error: 'bad_quantity', line: i };
    }
  }
  if (items.length === 0) return { error: 'need_material' };

  const db = await createClient();
  const row = { name, unit_id: unitId || null, is_active: id ? data.get('is_active') === 'on' : true };
  const saved = id
    ? await db.from('mixes').update(row).eq('id', id).select('id').single()
    : await db.from('mixes').insert(row).select('id').single();
  if (saved.error) return saved.error.code === '23505' ? { error: 'duplicate' } : { error: 'save_failed', detail: await explainError(saved.error) };
  // ponytail: two steps, not one transaction; if the second fails the work keeps no materials until it is saved again.
  const mixId = saved.data.id as string;
  const cleared = await db.from('mix_items').delete().eq('mix_id', mixId);
  const added = cleared.error ?? (await db.from('mix_items').insert(items.map((x) => ({ ...x, mix_id: mixId })))).error;
  if (added) return { error: 'save_failed', detail: await explainError(added) };
  revalidatePath('/masters/mixes');
  revalidatePath('/report');
  redirect('/masters/mixes');
}

/** The super-admin deletes a combination work into the recycle bin; saved daily reports keep its name on their own lines. */
export async function deleteMix(id: string): Promise<void> {
  await requireSuperadmin();
  if (await moveToBin('mixes', id)) redirect('/masters/mixes?error=delete_failed');
  revalidatePath('/masters/mixes');
  revalidatePath('/report');
  redirect('/masters/mixes');
}
