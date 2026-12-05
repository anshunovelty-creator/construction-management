import { requireProfile } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { toWorkbook, type Sheet } from '@/lib/workbook';
import { todayInIndia } from '../../entries/data';

interface Table { table_name: string; row_count: number; rows: Record<string, unknown>[] }

/**
 * The whole backup as one Excel file: a Checks sheet first (each table's rows in the database and in this file), then a
 * sheet per table with every row and column as stored. Owner only (the database checks again).
 */
export async function GET(): Promise<Response> {
  await requireProfile('owner');
  const db = await createClient();
  const { data, error } = await db.rpc('app_backup');
  if (error) return new Response(`Backup failed: ${error.message}`, { status: 500 });
  const tables = (data ?? []) as Table[];
  const checks: Sheet = {
    name: 'Checks',
    columns: ['Table', 'Rows in the database', 'Rows in this file', 'All there'],
    rows: tables.map((t) => [t.table_name, Number(t.row_count), t.rows.length, Number(t.row_count) === t.rows.length ? 'Yes' : 'NO']),
  };
  const sheets = tables.map((t): Sheet => {
    const columns = [...new Set(t.rows.flatMap((r) => Object.keys(r)))];
    return { name: t.table_name, columns, rows: t.rows.map((r) => columns.map((c) => r[c])) };
  });
  const file = await toWorkbook([checks, ...sheets]);
  return new Response(file, {
    headers: {
      'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-disposition': `attachment; filename="construction-ledger-backup-${todayInIndia()}.xlsx"`,
      'cache-control': 'no-store',
    },
  });
}
