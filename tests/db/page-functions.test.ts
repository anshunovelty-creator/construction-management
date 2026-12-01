import type { PGlite, PGliteInterface, Transaction } from '@electric-sql/pglite';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { siteCashExpense } from '@/lib/ledger/posting/cash';
import { openingMoneyBalance } from '@/lib/ledger/posting/opening';
import type { EntryDraft } from '@/lib/ledger/types';
import { asUser, createMigratedDb, createUser, seedBasics, type Seed } from './harness';

// One request per page part (2026-12-01): each function must give every login exactly what the separate requests did.

let template: PGlite;
let db: PGliteInterface;
let seed: Seed;
const users: Record<string, string> = {};

const post = async (user: string, draft: EntryDraft) =>
  asUser(db, user, (tx) => tx.query('select app_post_entry($1::jsonb, null)', [JSON.stringify(draft)]));
const one = async <T,>(tx: Transaction, sql: string, params: unknown[] = []) => (await tx.query<{ v: T }>(sql, params)).rows[0]!.v;

beforeAll(async () => {
  template = await createMigratedDb();
});

beforeEach(async () => {
  db = await template.clone();
  seed = await seedBasics(db);
  users.owner = await createUser(db, 'owner', 'Owner');
  users.office = await createUser(db, 'office', 'Priya', { firms: [seed.ab] });
  users.supervisor = await createUser(db, 'supervisor', 'Ramesh', { sites: [seed.svgSite] });
  users.labour = await createUser(db, 'labour', 'Lalit');
  await db.query('update money_accounts set holder_user_id = $1 where id = $2', [users.supervisor, seed.rameshCash.id]);
  await db.query('insert into working_firms (user_id, firm_id) values ($1, $2)', [users.office, seed.ab]);
  await post(users.owner, openingMoneyBalance({ account: seed.rameshCash, amountPaise: 2_000_000, asOf: '2026-10-01' }));
  await post(users.owner, openingMoneyBalance({ account: seed.abBank, amountPaise: 500_000, asOf: '2026-10-01' }));
  await post(users.supervisor, siteCashExpense({
    from: seed.rameshCash, siteId: seed.svgSite, costHead: 'labour', amountPaise: 50_000, expenseDate: '2026-10-22', narration: 'helpers',
  }));
});

describe('app_whoami', () => {
  it('gives each login what the four separate requests gave', async () => {
    for (const [role, id] of Object.entries(users)) {
      await asUser(db, id, async (tx) => {
        const who = await one<{ profile: { role: string } | null; firms: { id: string; name: string; runs_labour: boolean }[]; assigned: string[]; saved: string | null }>(tx, 'select app_whoami() as v');
        expect(who.profile?.role).toBe(role);
        expect(who.firms).toEqual((await tx.query('select id, name, runs_labour from firms order by name')).rows);
        expect([...who.assigned].sort()).toEqual((await tx.query<{ firm_id: string }>('select firm_id from user_firms where user_id = $1', [id])).rows.map((r) => r.firm_id).sort());
        expect(who.saved).toEqual((await tx.query<{ firm_id: string }>('select firm_id from working_firms where user_id = $1', [id])).rows[0]?.firm_id ?? null);
      });
    }
  });
});

describe('a firm’s accounts in one request', () => {
  it('gives each login the same last dates and day-end balances as asking account by account', async () => {
    for (const id of Object.values(users)) {
      await asUser(db, id, async (tx) => {
        for (const firm of [seed.ab, seed.jayraj]) {
          const accounts = (await tx.query<{ id: string }>('select id from money_accounts where firm_id = $1', [firm])).rows;
          const expected: Record<string, string> = {};
          for (const a of accounts) {
            const last = (await tx.query<{ d: string }>(`select entry_date::text as d from money_rows where money_account_id = $1 order by position desc limit 1`, [a.id])).rows[0];
            if (last) expected[a.id] = last.d;
          }
          expect(await one(tx, 'select app_last_money_dates($1) as v', [firm])).toEqual(expected);
        }
        const all = (await tx.query<{ id: string }>('select id from money_accounts where firm_id is not null')).rows;
        for (const day of ['2026-10-01', '2026-10-31']) {
          const expected: Record<string, number> = {};
          for (const a of all) {
            const at = (await tx.query<{ b: string }>(`select balance_paise as b from money_rows where money_account_id = $1 and entry_date <= $2 order by position desc limit 1`, [a.id, day])).rows[0];
            if (at) expected[a.id] = Number(at.b);
          }
          expect(await one(tx, 'select app_money_at($1) as v', [day])).toEqual(expected);
        }
      });
    }
  });
});
