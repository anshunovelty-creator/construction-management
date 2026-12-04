import type { PGlite, PGliteInterface } from '@electric-sql/pglite';
import { beforeAll, beforeEach, expect, it } from 'vitest';
import { onTab } from '@/app/(app)/salary/data';
import { asUser, createMigratedDb, createUser, seedBasics, type Seed } from './harness';

let template: PGlite;
let db: PGliteInterface;
let seed: Seed;

beforeAll(async () => {
  template = await createMigratedDb();
});

beforeEach(async () => {
  db = await template.clone();
  seed = await seedBasics(db);
});

it('keeps AJAX machine operators as staff only, off the daily report, and on their own Salary tab', async () => {
  const add = (kind: string, name: string, operator: boolean) => db.query<{ id: string }>(
    `insert into parties (kind, name, rate_paise, is_operator) values ($1, $2, 2000000, $3) returning id`, [kind, name, operator]);
  await add('staff', 'Sunil', false);
  await add('staff', 'Raju Operator', true);
  await expect(add('worker', 'Margub', true)).rejects.toThrow('parties_operator_is_staff');

  const ramesh = await createUser(db, 'supervisor', 'Ramesh', { sites: [seed.svgSite] });
  const listed = await asUser(db, ramesh, (tx) => tx.query<{ name: string }>(`select name from app_site_staff() order by name`));
  expect(listed.rows.map((r) => r.name)).toEqual(['Sunil']);

  // The office ticks a staff member as an operator from Setup.
  const office = await createUser(db, 'office', 'Office');
  await asUser(db, office, (tx) => tx.query(`update parties set is_operator = true where name = 'Sunil'`));
  expect((await db.query<{ n: number }>(`select count(*)::int as n from parties where is_operator`)).rows[0]!.n).toBe(2);

  // Each person on exactly one tab.
  const sunil = { kind: 'staff', is_operator: false }, raju = { kind: 'staff', is_operator: true }, margub = { kind: 'worker', is_operator: false };
  expect([onTab(sunil, 'staff'), onTab(sunil, 'operator'), onTab(sunil, 'worker')]).toEqual([true, false, false]);
  expect([onTab(raju, 'staff'), onTab(raju, 'operator'), onTab(raju, 'worker')]).toEqual([false, true, false]);
  expect([onTab(margub, 'staff'), onTab(margub, 'operator'), onTab(margub, 'worker')]).toEqual([false, false, true]);
});

it('takes a person’s PF switches and opening balance into the bin with them, but not their typed months', async () => {
  const owner = await createUser(db, 'owner', 'Owner', { superadmin: true });
  const add = async (name: string) => (await db.query<{ id: string }>(`insert into parties (kind, name, rate_paise) values ('staff', $1, 2500000) returning id`, [name])).rows[0]!.id;
  const raju = await add('Raju Operator');
  await asUser(db, owner, async (tx) => {
    await tx.query(`insert into salary_pf (party_id, from_month, cut) values ($1, '2026-11-01', false)`, [raju]);
    await tx.query(`insert into salary_openings (party_id, month, amount_paise) values ($1, '2026-11-01', 500000)`, [raju]);
  });
  await asUser(db, owner, (tx) => tx.query(`select app_bin_delete('workers', $1)`, [raju]));
  expect((await db.query(`select 1 from parties where id = $1`, [raju])).rows).toHaveLength(0);
  const bin = (await db.query<{ id: string }>(`select id from recycle_bin where record_id = $1`, [raju])).rows[0]!;
  await asUser(db, owner, (tx) => tx.query(`select app_bin_restore($1)`, [bin.id]));
  expect((await db.query(`select cut from salary_pf where party_id = $1`, [raju])).rows).toEqual([{ cut: false }]);
  expect((await db.query(`select amount_paise::int as a from salary_openings where party_id = $1`, [raju])).rows).toEqual([{ a: 500000 }]);

  // Typed months are history: still refused, and nothing is moved.
  await asUser(db, owner, (tx) => tx.query(`insert into salary_months (party_id, month, days, ot_hours, salary_paise) values ($1, '2026-11-01', 1, 0, 83333)`, [raju]));
  await expect(asUser(db, owner, (tx) => tx.query(`select app_bin_delete('workers', $1)`, [raju]))).rejects.toThrow('salary_months');
  expect((await db.query(`select 1 from salary_pf where party_id = $1`, [raju])).rows).toHaveLength(1);
});
