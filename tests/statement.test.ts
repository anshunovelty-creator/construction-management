import { describe, expect, it } from 'vitest';
import { buildStatement } from '@/lib/ledger/statement';

// A party whose books started with a first bill of 1,000 (typed as the opening), then a payment and a bill.
const rows = [
  { entry_id: 'a', date: '2026-09-15', debit: 0, credit: 1000 },
  { entry_id: 'b', date: '2026-09-16', debit: 200, credit: 0 },
  { entry_id: 'c', date: '2026-10-06', debit: 0, credit: 300 },
];

describe('first entry as the opening balance', () => {
  it('folds the first entry into the opening on all transactions', () => {
    const s = buildStatement(rows, '', '', { firstIsOpening: true });
    expect(s.opening).toBe(-1000);
    expect(s.openingDate).toBe('2026-09-15');
    expect(s.lines.map((l) => l.entry_id)).toEqual(['b', 'c']);
    expect(s.lines.map((l) => l.balance)).toEqual([-800, -1100]);
    expect([s.debit, s.credit, s.closing]).toEqual([200, 300, -1100]);
  });

  it('gives the same opening for a period from before or after the first entry', () => {
    expect(buildStatement(rows, '2026-09-01', '', { firstIsOpening: true }).opening).toBe(-1000);
    expect(buildStatement(rows, '2026-09-16', '', { firstIsOpening: true }).opening).toBe(-1000);
    expect(buildStatement(rows, '2026-10-01', '', { firstIsOpening: true }).opening).toBe(-800);
  });

  it('leaves everything else alone without the option, and before the first entry', () => {
    const plain = buildStatement(rows);
    expect([plain.opening, plain.openingDate, plain.lines.length, plain.closing]).toEqual([0, '', 3, -1100]);
    const early = buildStatement(rows, '', '2026-09-10', { firstIsOpening: true });
    expect([early.opening, early.openingDate, early.lines.length]).toEqual([0, '', 0]);
  });
});
