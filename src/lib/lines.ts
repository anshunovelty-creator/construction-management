import { createClient } from '@/lib/supabase/server';

/** The typed tables a line is taken off from, through app_remove_line (migration 20261204110000_remove_lines.sql). */
export type LineTable = 'work_done' | 'material_use' | 'labour_day' | 'other_cost' | 'stock_in' | 'asset_moves' | 'rentals'
  | 'machine_services' | 'salary_money' | 'labour_money';

const indiaDay = (at: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(at);

/**
 * Whether this person may take a typed line off (owner decision 2026-12-04): the super-admin any line; anyone else an
 * unpaid line they typed, on the day they typed it (India time). Only decides whether the button shows: the database
 * (app_remove_line) decides again.
 */
export function canRemoveLine(
  me: { user_id: string; is_superadmin: boolean },
  line: { created_by?: string | null; created_at?: string | null; entry_id?: string | null },
): boolean {
  if (me.is_superadmin) return true;
  return Boolean(line.created_by && line.created_at) && line.created_by === me.user_id && !line.entry_id
    && indiaDay(new Date(line.created_at!)) === indiaDay(new Date());
}

/**
 * Takes a typed line off: an unpaid one goes to the Recycle bin, a paid one takes its payment with it. Returns why it
 * was refused (an `errors.*` key), or null when it is gone.
 */
export async function removeLine(table: LineTable, id: string): Promise<string | null> {
  const { error } = await (await createClient()).rpc('app_remove_line', { p_table: table, p_id: id });
  if (!error) return null;
  if (error.message.includes('only_superadmin_remove')) return 'only_superadmin_remove';
  if (error.message.includes('paid together')) return 'paid_together';
  return 'not_removed';
}
