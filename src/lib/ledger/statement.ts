import type { Paise } from '@/lib/money';

/** One statement row: debits add to the balance, credits take from it. Dates are YYYY-MM-DD. */
export interface StatementInput {
  date: string;
  debit: Paise;
  credit: Paise;
  entry_id?: string;
}

export interface Statement<T extends StatementInput> {
  /** Everything before `from`, as one balance brought forward. */
  opening: Paise;
  /** With `firstIsOpening`, the date of the first entry folded into the opening; else empty. */
  openingDate: string;
  lines: (T & { balance: Paise })[];
  debit: Paise;
  credit: Paise;
  closing: Paise;
}

/**
 * A bank-statement view of rows already in date order: rows before `from` fold into the opening balance,
 * rows after `to` are left out, and each row carries the running balance (debit minus credit).
 * `firstIsOpening` (owner decision 2026-12-10, party, client and firm ledgers): the very first entry is the opening
 * balance typed when the books started (as a first bill or an opening entry), so it folds into Opening Balance
 * whatever the period, instead of showing as a transaction under an opening of 0.
 */
export function buildStatement<T extends StatementInput>(rows: T[], from = '', to = '', { firstIsOpening = false } = {}): Statement<T> {
  let opening = 0;
  let debit = 0;
  let credit = 0;
  let openingDate = '';
  const first = firstIsOpening ? rows[0] : undefined;
  const lines: Statement<T>['lines'] = [];
  for (const row of rows) {
    if (to && row.date > to) continue;
    if (first && (row === first || (first.entry_id && row.entry_id === first.entry_id))) {
      opening += row.debit - row.credit;
      openingDate = first.date;
      continue;
    }
    if (from && row.date < from) {
      opening += row.debit - row.credit;
      continue;
    }
    debit += row.debit;
    credit += row.credit;
    lines.push({ ...row, balance: opening + debit - credit });
  }
  return { opening, openingDate, lines, debit, credit, closing: opening + debit - credit };
}
