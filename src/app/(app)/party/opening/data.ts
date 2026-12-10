import { loadFailed } from '@/lib/errors';
import { explainError } from '@/lib/explain-error';
import { openingClientBalance, openingLoanBalance, openingVendorBalance } from '@/lib/ledger/posting/opening';
import type { createClient } from '@/lib/supabase/server';

type Db = Awaited<ReturnType<typeof createClient>>;

export interface Opening { entry_id: string; serial: string; entry_date: string; amount: number }

/** The opening balance of a party, client or lender in a firm: above zero still to pay, to come or to return; below zero extra. */
export type OpeningSide = 'party' | 'client' | 'lender';

export async function loadOpenings(db: Db, firmId: string, partyId: string, side: OpeningSide): Promise<Opening[]> {
  const { data, error } = side === 'lender'
    ? await db.from('loan_openings').select('entry_id, serial, entry_date, amount:amount_paise').eq('firm_id', firmId).eq('party_id', partyId)
    : side === 'client'
    ? await db.from('client_rows').select('entry_id, serial, entry_date, amount:receivable_paise').eq('firm_id', firmId).eq('party_id', partyId).eq('entry_type', 'opening')
    : await db.from('party_rows').select('entry_id, serial, entry_date, amount:amount_paise').eq('firm_id', firmId).eq('party_id', partyId).eq('entry_type', 'opening');
  if (error) loadFailed(error);
  return (data ?? []).map((r) => ({ ...r, amount: Number(r.amount) })) as Opening[];
}

export const sideOf = (kind: string): OpeningSide => (kind === 'client' ? 'client' : kind === 'lender' ? 'lender' : 'party');
/** The page an opening goes back to: the party's, client's or lender's own. */
export const pageOf = (side: OpeningSide, id: string) => (side === 'lender' ? `/borrowed/${id}` : `/${side}?id=${id}`);

/** The opening entry of a party, client or lender in one firm (above zero still to pay, to come or to return; below zero extra). */
export function openingDraft(firmId: string, side: OpeningSide, partyId: string, amountPaise: number, asOf: string) {
  return side === 'client' ? openingClientBalance({ client: { firmId, clientId: partyId }, amountPaise, asOf })
    : side === 'lender' ? openingLoanBalance({ firmId, lenderId: partyId, amountPaise, asOf })
    : openingVendorBalance({ firmId, vendorId: partyId, amountPaise, asOf });
}

/** Posts a new opening balance of a party, client or lender in one firm; the database's refusal, if any. The owner's check is the caller's. */
export async function postOpening(db: Db, firmId: string, side: OpeningSide, partyId: string, amountPaise: number, asOf: string) {
  const { error } = await db.rpc('app_post_entry', { p_entry: openingDraft(firmId, side, partyId, amountPaise, asOf) });
  return error ? explainError(error) : undefined;
}
