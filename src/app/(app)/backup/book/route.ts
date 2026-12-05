import { getTranslations } from 'next-intl/server';
import { requireProfile } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { loadNames, todayInIndia } from '../../entries/data';
import { buildBook } from '../book';

/** The backup anyone can read, as one Excel file (owner and super-admin). */
export async function GET(): Promise<Response> {
  await requireProfile('owner');
  const db = await createClient();
  const [t, names] = await Promise.all([getTranslations(), loadNames(db)]);
  const file = await buildBook(db, t, names);
  return new Response(file, {
    headers: {
      'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-disposition': `attachment; filename="Ledger book ${todayInIndia()}.xlsx"`,
      'cache-control': 'no-store',
    },
  });
}
