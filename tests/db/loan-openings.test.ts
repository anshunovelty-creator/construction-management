import type { PGlite, PGliteInterface } from '@electric-sql/pglite';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { reverseEntry } from '@/lib/ledger/lifecycle';
import { openingLoanBalance } from '@/lib/ledger/posting/opening';
import { postEntry } from '@/lib/ledger/repo';
import { createMigratedDb, OWNER, seedBasics, type Seed } from './harness';

let template: PGlite;
let db: PGliteInterface;
let seed: Seed;
let lender: string;

beforeAll(async () => {
  template = await createMigratedDb();
});

beforeEach(async () => {
  db = await template.clone();
  seed = await seedBasics(db);
  lender = (await db.query<{ id: string }>(`insert into parties (kind, name) values ('lender', 'Ramesh') returning id`)).rows[0]!.id;
});

const openings = async () => (await db.query<{ party_id: string; firm_id: string; amount_paise: number }>(
  `select party_id, firm_id, amount_paise::int as amount_paise from loan_openings`)).rows;

describe('money borrowed before the app', () => {
  it('posts against the loan account, names the lender, and drops out once cancelled', async () => {
    const draft = openingLoanBalance({ firmId: seed.jayraj, lenderId: lender, amountPaise: 50_000_00, asOf: '2026-11-01' });
    await postEntry(db, draft, OWNER);
    expect(await openings()).toEqual([{ party_id: lender, firm_id: seed.jayraj, amount_paise: 50_000_00 }]);
    await reverseEntry(db, draft.id, OWNER, 'typed twice');
    expect(await openings()).toEqual([]);
  });
});
