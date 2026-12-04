import type { PGlite, PGliteInterface, Transaction } from '@electric-sql/pglite';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { siteCashExpense } from '@/lib/ledger/posting/cash';
import { openingMoneyBalance } from '@/lib/ledger/posting/opening';
import { vendorBill } from '@/lib/ledger/posting/vendor';
import type { EntryDraft } from '@/lib/ledger/types';
import { asUser, createMigratedDb, createUser, seedBasics, type Seed } from './harness';

// Stored balances (2026-12-01): balance_totals must always equal adding up the lines afresh, and `balances` must give
// each login exactly what adding up the lines they may see gives.

const KEY = 'account, firm_id, counter_firm_id, money_account_id, party_id, site_id, work_order_id, cost_head';
const FRESH = `select ${KEY}, sum(amount_paise)::bigint as amount_paise from entry_lines group by ${KEY} having sum(amount_paise) <> 0`;
const sorted = async (q: PGliteInterface | Transaction, sql: string) =>
  (await q.query<Record<string, unknown>>(`select * from (${sql}) x order by ${KEY}`)).rows.map((r) => JSON.stringify(r));

let template: PGlite;
let db: PGliteInterface;
let seed: Seed;
let owner: string;
let office: string;
let supervisor: string;

const post = async (user: string, draft: EntryDraft): Promise<string> =>
  asUser(db, user, async (tx) => (await tx.query<{ r: { id: string } }>('select app_post_entry($1::jsonb, null) as r', [JSON.stringify(draft)])).rows[0]!.r.id);

beforeAll(async () => {
  template = await createMigratedDb();
});

beforeEach(async () => {
  db = await template.clone();
  seed = await seedBasics(db);
  owner = await createUser(db, 'owner', 'Owner', { superadmin: true });
  office = await createUser(db, 'office', 'Priya', { firms: [seed.ab] });
  supervisor = await createUser(db, 'supervisor', 'Ramesh', { sites: [seed.svgSite] });
  await db.query('update money_accounts set holder_user_id = $1 where id = $2', [supervisor, seed.rameshCash.id]);
  const bill = await post(owner, vendorBill({
    firmId: seed.ab, vendorId: seed.ansari, siteId: seed.svgSite, billDate: '2026-10-22', billNo: 'B-1',
    items: [{ costHead: 'material', amountPaise: 100_000 }],
  }));
  await post(owner, openingMoneyBalance({ account: seed.rameshCash, amountPaise: 2_000_000, asOf: '2026-10-01' }));
  await post(supervisor, siteCashExpense({
    from: seed.rameshCash, siteId: seed.svgSite, costHead: 'labour', amountPaise: 50_000, expenseDate: '2026-10-22', narration: 'helpers',
  }));
  // A cancel posts the opposite lines: the bill's sums go back to nothing.
  await asUser(db, owner, (tx) => tx.query(`select app_reverse_entry($1, 'entered twice')`, [bill]));
});

describe('stored balances', () => {
  it('always equal adding up the lines afresh, after posting and cancelling', async () => {
    const fresh = await sorted(db, FRESH);
    expect(fresh.length).toBeGreaterThan(0);
    expect(await sorted(db, `select ${KEY}, amount_paise from balance_totals where amount_paise <> 0`)).toEqual(fresh);
    expect(await asUser(db, owner, (tx) => sorted(tx, 'select * from balances'))).toEqual(fresh);
  });

  it('give office staff and supervisors only the sums of the lines they may see, and never the stored table', async () => {
    for (const user of [office, supervisor]) {
      const [seen, theirs, stored] = await asUser(db, user, async (tx) => [
        await sorted(tx, 'select * from balances'),
        await sorted(tx, FRESH),
        (await tx.query('select 1 from balance_totals')).rows.length,
      ] as const);
      expect(seen).toEqual(theirs);
      expect(stored).toBe(0);
    }
    // Office staff of A B Infra see nothing of Jayraj Infra.
    const officeFirms = await asUser(db, office, async (tx) =>
      (await tx.query<{ firm_id: string | null }>('select distinct firm_id from balances')).rows.map((r) => r.firm_id));
    expect(officeFirms).not.toContain(seed.jayraj);
  });
});
