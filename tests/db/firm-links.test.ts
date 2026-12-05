import type { PGlite, PGliteInterface } from '@electric-sql/pglite';
import { beforeAll, beforeEach, expect, it } from 'vitest';
import { linked, mayBill, type FirmLink } from '@/app/(app)/between/data';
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
  // The seed's Ansari is a party; the firm that runs labour is a third firm here.
  seed.ansari = (await db.query<{ id: string }>(`insert into firms (code, name, runs_labour) values ('AE', 'Ansari Firm', true) returning id`)).rows[0]!.id;
});

it('lets only the owner switch who bills whom, hides it from the Labour login, and keeps it one way', async () => {
  const owner = await createUser(db, 'owner', 'Owner');
  const office = await createUser(db, 'office', 'Office', { firms: [seed.jayraj, seed.ab] });
  const labour = await createUser(db, 'labour', 'Labour');
  const link = (supplier: string, taker: string, on: boolean) =>
    `insert into firm_links (supplier_id, taker_id, is_active) values ('${supplier}', '${taker}', ${on})
     on conflict (supplier_id, taker_id) do update set is_active = excluded.is_active`;

  await asUser(db, owner, (tx) => tx.query(link(seed.ansari, seed.jayraj, true)));
  await asUser(db, owner, (tx) => tx.query(link(seed.ansari, seed.ab, true)));
  await expect(asUser(db, office, (tx) => tx.query(link(seed.jayraj, seed.ab, true)))).rejects.toThrow();
  await expect(asUser(db, owner, (tx) => tx.query(link(seed.ab, seed.ab, true)))).rejects.toThrow('firm_links_two_firms');

  const read = async (user: string) => (await asUser(db, user, (tx) => tx.query<FirmLink>(`select id, supplier_id, taker_id, is_active from firm_links`))).rows;
  expect(await read(labour)).toHaveLength(0);
  const links = await read(office);
  expect(links).toHaveLength(2);
  expect(mayBill(links, seed.ansari, seed.jayraj)).toBe(true);
  expect(mayBill(links, seed.jayraj, seed.ansari)).toBe(false);
  expect(linked(links, seed.jayraj, seed.ansari)).toBe(true);
  expect(linked(links, seed.jayraj, seed.ab)).toBe(false);

  // Switched off, the pair is apart again; the change log keeps both changes.
  await asUser(db, owner, (tx) => tx.query(link(seed.ansari, seed.ab, false)));
  expect(linked(await read(owner), seed.ansari, seed.ab)).toBe(false);
  expect((await db.query(`select 1 from master_changes where table_name = 'firm_links'`)).rows.length).toBeGreaterThanOrEqual(3);
});
