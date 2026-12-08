import type { PGlite, PGliteInterface } from '@electric-sql/pglite';
import { beforeAll, beforeEach, expect, it } from 'vitest';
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

const add = (kind: string, name: string, list: string, rate = 3000000) => db.query<{ id: string }>(
  `insert into parties (kind, name, rate_paise, staff_list) values ($1, $2, $3, $4) returning id`, [kind, name, rate, list]);

it('keeps a staff member once on the daily report (supervisor rate) and once on Salary (what is paid), by the same name', async () => {
  await add('staff', 'Ajith', 'report', 3000000);
  await add('staff', 'Ajith', 'salary', 1800000);
  await add('staff', 'Sunil', 'both');
  // A second report record, or a second salary one, by the same name is still refused.
  await expect(add('staff', 'Ajith', 'both')).rejects.toThrow('parties_kind_name_key');
  await expect(add('staff', 'Ajith', 'salary')).rejects.toThrow('parties_kind_name_key');
  // Only staff and workers are on one list.
  await expect(add('vendor', 'Margub Traders', 'report')).rejects.toThrow('parties_staff_list_is_person');

  // The daily report offers the report and both records, never the salary-only one.
  const ramesh = await createUser(db, 'supervisor', 'Ramesh', { sites: [seed.svgSite] });
  const listed = await asUser(db, ramesh, (tx) => tx.query<{ name: string; rate_paise: string }>(`select name, rate_paise from app_site_staff() order by name`));
  expect(listed.rows.map((r) => [r.name, Number(r.rate_paise)])).toEqual([['Ajith', 3000000], ['Sunil', 3000000]]);
});

it('keeps the Skill list (workers on Salary) apart from the daily report, out of a supervisor\'s sight and hands', async () => {
  await add('worker', 'Margub', 'report', 70000);
  await add('worker', 'Margub', 'salary', 0);
  await add('worker', 'Imran', 'both', 60000);
  await expect(add('worker', 'Margub', 'salary')).rejects.toThrow('parties_kind_name_key');

  const ramesh = await createUser(db, 'supervisor', 'Ramesh', { sites: [seed.svgSite] });
  const seen = await asUser(db, ramesh, (tx) => tx.query<{ name: string; staff_list: string }>(
    `select name, staff_list from parties where kind = 'worker' order by name, staff_list`));
  expect(seen.rows.map((r) => [r.name, r.staff_list])).toEqual([['Imran', 'both'], ['Margub', 'report']]);
  // A supervisor adds report workers only, and cannot move one onto Salary.
  await expect(asUser(db, ramesh, (tx) => tx.query(`insert into parties (kind, name, rate_paise, staff_list) values ('worker', 'Asif', 50000, 'salary')`)))
    .rejects.toThrow('row-level security');
  await expect(asUser(db, ramesh, (tx) => tx.query(`insert into parties (kind, name, rate_paise) values ('worker', 'Asif', 50000)`)))
    .rejects.toThrow('row-level security');
  await asUser(db, ramesh, (tx) => tx.query(`insert into parties (kind, name, rate_paise, staff_list) values ('worker', 'Asif', 50000, 'report')`));
  await expect(asUser(db, ramesh, (tx) => tx.query(`update parties set staff_list = 'salary' where name = 'Imran'`)))
    .rejects.toThrow('row-level security');
});
