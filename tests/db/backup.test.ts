import type { PGlite, PGliteInterface } from '@electric-sql/pglite';
import { beforeAll, beforeEach, expect, it } from 'vitest';
import { sheetNames } from '@/lib/workbook';
import { asUser, createMigratedDb, createUser, seedBasics } from './harness';

let template: PGlite;
let db: PGliteInterface;

beforeAll(async () => {
  template = await createMigratedDb();
});

beforeEach(async () => {
  db = await template.clone();
  await seedBasics(db);
});

it('gives the owner every table whole, past the read rules, and nobody else anything', async () => {
  const owner = await createUser(db, 'owner', 'Owner');
  const office = await createUser(db, 'office', 'Office');
  const labour = await createUser(db, 'labour', 'Labour');
  type Row = { table_name: string; row_count: number; rows: unknown[] };
  const backup = (await asUser(db, owner, (tx) => tx.query<Row>(`select table_name, row_count::int as row_count, rows from app_backup()`))).rows;
  const tables = (await db.query<{ tablename: string }>(`select tablename from pg_tables where schemaname = 'public' order by tablename`)).rows;
  expect(backup.map((t) => t.table_name)).toEqual(tables.map((t) => t.tablename));
  for (const t of backup) expect(t.rows).toHaveLength(t.row_count);
  // Profiles hold every login, which an owner's read rules would also show; firms are in it with their names.
  expect(backup.find((t) => t.table_name === 'profiles')!.row_count).toBe(3);
  expect(backup.find((t) => t.table_name === 'firms')!.row_count).toBeGreaterThanOrEqual(2);
  for (const who of [office, labour]) {
    await expect(asUser(db, who, (tx) => tx.query(`select * from app_backup()`))).rejects.toThrow('not_allowed');
  }
});

it('names sheets the way Excel allows', () => {
  expect(sheetNames(['labour_charge_rates', 'a:b/c', '', 'x'.repeat(40), 'x'.repeat(40), 'Firms', 'firms'])).toEqual([
    'labour_charge_rates', 'a b c', 'Sheet', 'x'.repeat(31), `${'x'.repeat(29)} 2`, 'Firms', 'firms 2',
  ]);
});
