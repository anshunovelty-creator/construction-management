import type { PGlite, PGliteInterface } from '@electric-sql/pglite';
import { beforeAll, beforeEach, expect, it } from 'vitest';
import { openingMoneyBalance } from '@/lib/ledger/posting/opening';
import { vendorPayment } from '@/lib/ledger/posting/vendor';
import { postEntry } from '@/lib/ledger/repo';
import { asUser, createMigratedDb, createUser, OWNER, seedBasics, type Seed } from './harness';

// Owner decision 2026-12-04: a typed line comes off only through app_remove_line. Whoever typed it may take it off on the
// day they typed it, unless it is paid; any other line only the super-admin. Unpaid lines go to the Recycle bin.

let template: PGlite;
let db: PGliteInterface;
let seed: Seed;
let cement: string;
let ramesh: string;
let suresh: string;
let owner: string;
let admin: string;

beforeAll(async () => {
  template = await createMigratedDb();
});

beforeEach(async () => {
  db = await template.clone();
  seed = await seedBasics(db);
  cement = (await db.query<{ id: string }>(
    `insert into materials (name, unit_id) select 'Cement', id from units where name = 'Bags' returning id`)).rows[0]!.id;
  ramesh = await createUser(db, 'supervisor', 'Ramesh', { sites: [seed.svgSite] });
  suresh = await createUser(db, 'supervisor', 'Suresh', { sites: [seed.svgSite] });
  owner = await createUser(db, 'owner', 'Owner');
  admin = await createUser(db, 'owner', 'Admin', { superadmin: true });
});

const arrive = async (user: string) => (await asUser(db, user, (tx) => tx.query<{ id: string }>(
  `insert into stock_in (site_id, in_date, material_id, quantity) values ($1, '2026-12-01', $2, 10) returning id`,
  [seed.svgSite, cement]))).rows[0]!.id;
const remove = (user: string, id: string) => asUser(db, user, (tx) => tx.query(`select app_remove_line('stock_in', $1)`, [id]));
const exists = async (id: string) => (await db.query(`select 1 from stock_in where id = $1`, [id])).rows.length === 1;

it('lets whoever typed a line take it off that day, into the Recycle bin', async () => {
  const id = await arrive(ramesh);
  await expect(remove(suresh, id)).rejects.toThrow('only_superadmin_remove');
  await expect(remove(owner, id)).rejects.toThrow('only_superadmin_remove');
  await remove(ramesh, id);
  expect(await exists(id)).toBe(false);
  const { rows } = await db.query<{ kind: string; name: string }>(`select kind, name from recycle_bin where record_id = $1`, [id]);
  expect(rows).toEqual([{ kind: 'line-stock_in', name: expect.stringContaining('Cement 10') }]);
  // The super-admin can put it back, as it was.
  const bin = (await db.query<{ id: string }>(`select id from recycle_bin where record_id = $1`, [id])).rows[0]!.id;
  await expect(asUser(db, ramesh, (tx) => tx.query(`select app_bin_restore($1)`, [bin]))).rejects.toThrow();
  await asUser(db, admin, (tx) => tx.query(`select app_bin_restore($1)`, [bin]));
  expect(await exists(id)).toBe(true);
});

it('leaves a line typed on an earlier day to the super-admin', async () => {
  const id = await arrive(ramesh);
  await db.query(`update stock_in set created_at = now() - interval '2 days' where id = $1`, [id]);
  await expect(remove(ramesh, id)).rejects.toThrow('only_superadmin_remove');
  await remove(admin, id);
  expect(await exists(id)).toBe(false);
});

it('closes straight removal for everyone, the super-admin too', async () => {
  const id = await arrive(ramesh);
  for (const user of [ramesh, owner, admin]) {
    const { affectedRows } = await asUser(db, user, (tx) => tx.query(`delete from stock_in where id = $1`, [id]));
    expect(affectedRows).toBe(0);
  }
  expect(await exists(id)).toBe(true);
});

it('takes only the lines it knows', async () => {
  await expect(asUser(db, admin, (tx) => tx.query(`select app_remove_line('parties', $1)`, [seed.ansari]))).rejects.toThrow('not_allowed');
});

it('lets the super-admin delete an entry ticked in Match with bank in one step, nobody else', async () => {
  await postEntry(db, openingMoneyBalance({ account: seed.jayrajBank, amountPaise: 1_000_00, asOf: '2026-11-01' }), OWNER);
  const paid = await postEntry(db, vendorPayment({ billFirmId: seed.jayraj, vendorId: seed.ansari, from: seed.jayrajBank, amountPaise: 100_00, paymentDate: '2026-11-05' }), OWNER);
  await asUser(db, owner, (tx) => tx.query(`insert into bank_ticks (entry_id, money_account_id, cleared_on) values ($1, $2, '2026-11-06')`, [paid.id, seed.jayrajBank.id]));
  await expect(asUser(db, admin, (tx) => tx.query(`select app_reverse_entry($1, 'wrong')`, [paid.id]))).rejects.toThrow();
  await expect(asUser(db, owner, (tx) => tx.query(`select app_untick_and_delete($1, 'wrong')`, [paid.id]))).rejects.toThrow('only the super-admin');
  await asUser(db, admin, (tx) => tx.query(`select app_untick_and_delete($1, 'wrong')`, [paid.id]));
  expect((await db.query(`select 1 from bank_ticks where entry_id = $1`, [paid.id])).rows).toEqual([]);
  expect((await db.query<{ status: string }>(`select status from entry_status where entry_id = $1`, [paid.id])).rows[0]!.status).toBe('cancelled');
});
