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
  // Only staff are on one list.
  await expect(add('worker', 'Margub', 'report')).rejects.toThrow('parties_staff_list_is_staff');

  // The daily report offers the report and both records, never the salary-only one.
  const ramesh = await createUser(db, 'supervisor', 'Ramesh', { sites: [seed.svgSite] });
  const listed = await asUser(db, ramesh, (tx) => tx.query<{ name: string; rate_paise: string }>(`select name, rate_paise from app_site_staff() order by name`));
  expect(listed.rows.map((r) => [r.name, Number(r.rate_paise)])).toEqual([['Ajith', 3000000], ['Sunil', 3000000]]);
});
