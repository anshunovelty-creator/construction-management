import type { SupabaseClient } from '@supabase/supabase-js';
import { toWorkbook, type Sheet } from '@/lib/workbook';

interface Table { table_name: string; row_count: number; rows: Record<string, unknown>[] }

/**
 * Every table as one Excel file: a Checks sheet first (each table's rows in the database and in this file), then a
 * sheet per table with every row and column as stored. Owner only (`app_backup` checks).
 */
export async function backupTables(db: Pick<SupabaseClient, 'rpc'>): Promise<ArrayBuffer> {
  const { data, error } = await db.rpc('app_backup');
  if (error) throw new Error(`Backup failed: ${error.message}`);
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
  return toWorkbook([checks, ...sheets]);
}
