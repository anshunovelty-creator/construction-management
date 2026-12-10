import { describe, expect, it } from 'vitest';
import { classifyError, fromDigest, loadFailed } from '@/lib/errors';

describe('classifyError', () => {
  it.each([
    // The books' own refusals a person can act on: shown as said, dates as the app writes them.
    [{ code: 'P0001', message: 'not enough cash: "Cash" would go below zero on 2026-12-05' }, 'rule', 'Not enough money in "Cash" on 5 Dec 2026: cash can never go below zero. Enter the money that came in first, or pay from a bank.'],
    [{ code: 'P0001', message: 'books are locked through 2026-11-30' }, 'rule', 'The books are closed up to 30 Nov 2026 (Close a month), so nothing can be dated on or before it. Pick a later date, or ask the owner.'],
    [{ code: 'P0001', message: 'this cost is already paid or removed' }, 'rule', 'This was already paid or removed, perhaps from another phone. Reload the page to see it.'],
    [new Error('choose a type, or a material'), 'rule', 'choose a type, or a material'],
    // Not allowed to this login, with the reason when the database gave one.
    [{ code: 'P0001', message: 'you cannot pay salaries' }, 'allowed', 'you cannot pay salaries'],
    [{ code: 'P0001', message: 'only the super-admin can delete or change entries' }, 'allowed', 'only the super-admin can delete or change entries'],
    [{ code: '42501', message: 'new row violates row-level security policy for table "parties"' }, 'allowed', undefined],
    ['not_allowed', 'allowed', undefined],
    // The usual database refusals.
    [{ code: '23505', message: 'duplicate key value violates unique constraint "parties_kind_name_key"' }, 'duplicate', undefined],
    [{ code: '23503', message: 'update or delete on table "sites" violates foreign key constraint' }, 'in_use', undefined],
    [{ code: '22003', message: 'numeric field overflow' }, 'too_big', undefined],
    [{ code: 'P0001', message: 'entry 5c5ee3ca-6e73-4800-af70-034d7b0205e8 not found' }, 'gone', undefined],
    [{ code: 'P0001', message: 'party 5c5ee3ca-6e73-4800-af70-034d7b0205e8 is not a worker or staff' }, 'ours', undefined],
    ['not_found', 'gone', undefined],
    // Connection and sign-in.
    [new TypeError('fetch failed'), 'connection', undefined],
    [new TypeError('Failed to fetch'), 'connection', undefined],
    [{ code: '57014', message: 'canceling statement due to statement timeout' }, 'connection', undefined],
    [{ code: 'PGRST301', message: 'JWT expired' }, 'signed_out', undefined],
    [{ code: 'P0001', message: 'not signed in, or this account is deactivated' }, 'signed_out', undefined],
    // Faults of ours: never put on the person.
    [{ code: 'P0001', message: 'entry does not balance: lines sum to 5 paise' }, 'ours', undefined],
    [{ code: '23514', message: 'new row for relation "parties" violates check constraint "x"' }, 'ours', undefined],
    [{ code: '22P02', message: 'invalid input syntax for type uuid: "abc"' }, 'ours', undefined],
    [new TypeError("Cannot read properties of undefined (reading 'id')"), 'ours', undefined],
    ['has_months', 'ours', undefined],
    // An entry named by its id: the reason still shows.
    [{ code: 'P0001', message: 'entry 5c5ee3ca-6e73-4800-af70-034d7b0205e8 is already cancelled' }, 'rule', 'this entry is already cancelled'],
    [{ code: 'P0001', message: 'only the super-admin can delete or change entry 5c5ee3ca-6e73-4800-af70-034d7b0205e8' }, 'allowed', 'only the super-admin can delete or change this entry'],
    [{ code: 'P0001', message: 'entry id 5c5ee3ca-6e73-4800-af70-034d7b0205e8 is already in use' }, 'rule', 'This was already saved. Reload the page to see it.'],
    [new RangeError('Invalid time value'), 'ours', undefined],
    [null, 'ours', undefined],
  ])('%o is %s', (error, kind, text) => {
    expect(classifyError(error)).toEqual(text === undefined ? { kind } : { kind, text });
  });
});

describe('loadFailed', () => {
  it('throws with the kind and a reference in the digest, which the crash card reads back', () => {
    let thrown: (Error & { digest?: string }) | undefined;
    const log = console.error;
    console.error = () => {};
    try { loadFailed({ message: 'fetch failed' }, 'bankbook'); } catch (e) { thrown = e as Error & { digest?: string }; }
    console.error = log;
    expect(fromDigest(thrown?.digest)).toEqual({ kind: 'connection', ref: expect.stringMatching(/^[A-Z0-9]+$/) });
    expect(fromDigest('1234567890')).toBeNull();
  });
});
