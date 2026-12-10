'use server';

import { revalidatePath, updateTag } from 'next/cache';
import { redirect } from 'next/navigation';
import { getWorkingFirm, requireProfile, whoamiTag } from '@/lib/auth';
import { pathAfterSwitch } from '@/lib/firm';
import { createClient } from '@/lib/supabase/server';
import { linked, loadLinks } from '../between/data';

export type SwitchState = { failed?: boolean };

/**
 * Makes the chosen firm the working firm, then reloads the page the person is on (`path`), or, when that page belonged
 * to the firm left (an account with another firm, a bank), the new firm's matching page (`pathAfterSwitch`).
 * The database checks they may use it.
 */
export async function switchFirm(_state: SwitchState, data: FormData): Promise<SwitchState> {
  const [profile, working] = await Promise.all([requireProfile('owner', 'office'), getWorkingFirm()]);
  const from = working?.firm.id;
  const to = String(data.get('firm') ?? '');
  const path = String(data.get('path') ?? '');
  const db = await createClient();
  const { error } = await db.rpc('app_set_my_firm', { p_firm_id: to });
  if (error) return { failed: true };
  updateTag(whoamiTag(profile.user_id)); // the saved working firm is part of whoami, kept five minutes
  const links = /^\/(between|ledger)/.test(path) ? await loadLinks(db) : [];
  const next = from ? pathAfterSwitch(path, from, to, (a, b) => linked(links, a, b)) : path;
  revalidatePath('/', 'layout');
  if (next !== path) redirect(next);
  return {};
}
