import { requireProfile } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { todayInIndia } from '../../entries/data';
import { backupTables } from './tables';

/** The whole backup as one Excel file (owner only; the database checks again). */
export async function GET(): Promise<Response> {
  await requireProfile('owner');
  const db = await createClient();
  let file: ArrayBuffer;
  try {
    file = await backupTables(db);
  } catch (e) {
    return new Response((e as Error).message, { status: 500 });
  }
  return new Response(file, {
    headers: {
      'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-disposition': `attachment; filename="construction-ledger-backup-${todayInIndia()}.xlsx"`,
      'cache-control': 'no-store',
    },
  });
}
