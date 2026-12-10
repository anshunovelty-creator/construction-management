import type { PGlite, PGliteInterface } from '@electric-sql/pglite';
import { beforeAll, beforeEach, expect, it } from 'vitest';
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

it('stamps who last saved a row, so live updates can skip the saver\'s own page', async () => {
  const ramesh = await createUser(db, 'supervisor', 'Ramesh');
  const owner = await createUser(db, 'owner', 'Owner');
  const by = async () => (await db.query<{ changed_by: string | null }>(`select changed_by from parties where name = 'Asif'`)).rows[0]?.changed_by;

  await asUser(db, ramesh, (tx) => tx.query(`insert into parties (kind, name, rate_paise, staff_list) values ('worker', 'Asif', 50000, 'report')`));
  expect(await by()).toBe(ramesh);
  await asUser(db, owner, (tx) => tx.query(`update parties set rate_paise = 60000 where name = 'Asif'`));
  expect(await by()).toBe(owner);
});
