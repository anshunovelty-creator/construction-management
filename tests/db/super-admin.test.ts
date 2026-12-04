import type { PGlite, PGliteInterface } from '@electric-sql/pglite';
import { beforeAll, beforeEach, expect, it } from 'vitest';
import { openingMoneyBalance } from '@/lib/ledger/posting/opening';
import { vendorBill } from '@/lib/ledger/posting/vendor';
import type { EntryDraft } from '@/lib/ledger/types';
import { asUser, createMigratedDb, createUser, seedBasics, type Seed } from './harness';

// Super-admin (owner decision 2026-12-04): a mark on an owner login, used only to delete and change entries and to use
// the Recycle bin. The app's own replacing steps (openings, Labour supplied, Money not yet known) stay as they were.

let template: PGlite;
let db: PGliteInterface;
let seed: Seed;
let owner: string;
let admin: string;

const rpc = (user: string, sql: string, params: unknown[] = []) => asUser(db, user, (tx) => tx.query(sql, params));
const post = async (user: string, draft: EntryDraft) =>
  (await rpc(user, 'select app_post_entry($1::jsonb, null) as r', [JSON.stringify(draft)])).rows[0] as { r: { id: string } };
const bill = (firmId: string) => vendorBill({
  firmId, vendorId: seed.ansari, siteId: seed.svgSite, billDate: '2026-11-20', billNo: 'B-7',
  items: [{ costHead: 'material', amountPaise: 100_000 }], gstPaise: 18_000,
});
const status = async (id: string) =>
  (await db.query<{ status: string }>('select status from entry_status where entry_id = $1', [id])).rows[0]!.status;

beforeAll(async () => {
  template = await createMigratedDb();
});

beforeEach(async () => {
  db = await template.clone();
  seed = await seedBasics(db);
  owner = await createUser(db, 'owner', 'Owner');
  admin = await createUser(db, 'owner', 'Admin', { superadmin: true });
});

it('lets only the super-admin delete an entry, which then leaves the GST record and the balances', async () => {
  const { r } = await post(owner, bill(seed.ab));
  const office = await createUser(db, 'office', 'Priya', { firms: [seed.ab] });
  for (const who of [owner, office]) {
    await expect(rpc(who, 'select app_reverse_entry($1, $2)', [r.id, 'wrong firm'])).rejects.toThrow('only the super-admin');
    await expect(rpc(who, 'select app_reject_entry($1, $2)', [r.id, 'wrong firm'])).rejects.toThrow('only the super-admin');
  }
  expect((await db.query('select 1 from gst_rows where entry_id = $1', [r.id])).rows).toHaveLength(1);

  await rpc(admin, 'select app_reverse_entry($1, $2)', [r.id, 'wrong firm']);
  expect(await status(r.id)).toBe('cancelled');
  expect((await db.query('select 1 from gst_rows where entry_id = $1', [r.id])).rows).toHaveLength(0);
  expect((await db.query('select 1 from party_rows where entry_id = $1', [r.id])).rows).toHaveLength(0);
  const left = await db.query<{ n: string }>(
    `select coalesce(sum(amount_paise), 0)::text as n from entry_lines where firm_id = $1 and party_id = $2`, [seed.ab, seed.ansari]);
  expect(left.rows[0]!.n).toBe('0');
});

it('lets only the super-admin change an entry, for example into the right firm', async () => {
  const { r } = await post(owner, bill(seed.ab));
  const replace = (who: string) => rpc(who, 'select app_replace_entry($1, $2::jsonb, $3)', [r.id, JSON.stringify(bill(seed.jayraj)), 'wrong firm']);
  await expect(replace(owner)).rejects.toThrow('only the super-admin');
  await replace(admin);
  expect(await status(r.id)).toBe('cancelled');
  const firms = await db.query<{ firm_id: string }>(`select firm_id from gst_rows`);
  expect(firms.rows.map((f) => f.firm_id)).toEqual([seed.jayraj]);
});

it('still lets the owner change or take off an opening balance', async () => {
  const opening = (paise: number) => openingMoneyBalance({ account: seed.abBank, amountPaise: paise, asOf: '2026-10-01' });
  const { r } = await post(owner, opening(500_000));
  await rpc(owner, 'select app_replace_entry($1, $2::jsonb, $3)', [r.id, JSON.stringify(opening(600_000)), 'typed wrong']);
  expect(await status(r.id)).toBe('cancelled');
});

it('lets only a super-admin make or change a super-admin, and keeps the last one', async () => {
  await expect(rpc(owner, 'update profiles set is_superadmin = true where user_id = $1', [owner])).rejects.toThrow('only a super-admin');
  await expect(rpc(owner, 'update profiles set is_active = false where user_id = $1', [admin])).rejects.toThrow('only a super-admin');
  await expect(rpc(owner, 'update profiles set full_name = $2 where user_id = $1', [admin, 'X'])).rejects.toThrow('only a super-admin');
  await expect(rpc(admin, 'update profiles set is_superadmin = false where user_id = $1', [admin])).rejects.toThrow('last super-admin');
  await expect(db.query('update profiles set role = $2 where user_id = $1', [admin, 'office'])).rejects.toThrow('profiles_superadmin_is_owner');
  // The owner still changes everyone else.
  await rpc(owner, 'update profiles set full_name = $2 where user_id = $1', [owner, 'Owner Two']);
});
