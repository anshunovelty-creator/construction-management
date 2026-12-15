import { createTranslator } from 'next-intl';
import { expect, it } from 'vitest';
import { reportPdf } from '@/app/(app)/report/report-pdf';
import type { SheetData } from '@/app/(app)/report/print-sheet';
import { drawable } from '@/components/ledger-pdf/document';
import { monthsTable } from '@/components/ledger-pdf/person';
import messages from '../messages/en.json';

const t = createTranslator({ locale: 'en', messages }) as never;
const sheet: SheetData = {
  firm: 'AB Infra', site: 'SVG', date: '15 Dec 2026', preparedBy: 'Ravi', printedOn: '15 Dec 2026, 5:10 pm',
  work: [{ no: 1, name: 'PCC', location: 'Block A', total: 300_000, rows: [
    { id: 'a', measurement: '2 × 4 × 0.5', quantity: 4, unit: 'M3', rate: 50_000, amount: 200_000 },
    { id: 'b', measurement: '2 × 2 × 0.5', quantity: 2, unit: 'M3', rate: 50_000, amount: 100_000 },
  ] }],
  material: [
    { name: 'PCC 1:2:4', total: 40_000, rows: [{ id: 'c', name: 'Cement', quantity: 1, unit: 'Bags', rate: 40_000, amount: 40_000, left: '9 Bags', remark: 'x' }] },
    { name: '', total: 0, rows: [{ id: 'd', name: 'Sand', quantity: 3, unit: 'CFT', rate: null, amount: 0, left: '', remark: '' }] },
  ],
  labour: [
    { id: 'e', name: 'Ajay', staff: true, present: true, mark: 'P', ot: 0, dayPay: 70_000, amount: 70_000 },
    { id: 'f', name: 'Vijay', staff: false, present: false, mark: 'A', ot: 0, dayPay: 60_000, amount: 0 },
  ],
  other: [{ id: 'g', description: 'Tractor', head: 'Machine hire', quantity: 1, rate: 90_000, amount: 90_000 }],
  note: 'Extra work at gate',
  totals: { work: 300_000, material: 40_000, labour: 0, staff: 70_000, other: 90_000, cost: 200_000, profit: 100_000 },
};

it('puts every section of the printed sheet in the report PDF, each row as wide as its table', () => {
  const pdf = reportPdf(sheet, t);
  expect(pdf.sections.map((s) => s.title.slice(0, 3))).toEqual(['1. ', '2. ', '3. ', '4. ', '5. ', '6. ']);
  for (const s of pdf.sections) {
    if ('text' in s) continue;
    for (const cells of [...s.rows.map((r) => r.cells), ...(s.foot ?? [])]) {
      expect(cells.reduce((n, c) => n + (typeof c === 'string' ? 1 : c.span ?? 1), 0)).toBe(s.head.length);
    }
  }
  const text = JSON.stringify(pdf);
  for (const word of ['AB Infra', 'SVG', 'Ravi', '1.1', '1.2', 'Block A', '2 × 2 × 0.5', 'PCC total', 'PCC 1:2:4', 'Cement', 'Other materials', '9 Bags', 'Ajay (Staff)', 'Absent', 'Tractor', 'Machine hire', 'Extra work at gate', '₹3,000', '₹400', '₹700', '₹900', '₹2,000', '₹1,000']) expect(text).toContain(word);
  expect(pdf.signs).toEqual([{ name: 'Ravi', role: 'Site supervisor' }, { role: 'Checked by' }]);
  // A day's absence never shows the pay it would have earned.
  expect(text).not.toContain('₹600');
});

it('keeps what the PDF font can draw and marks what it cannot', () => {
  expect(drawable('2 × 4.3 m² · ₹1,20,000 − ½ ’ok’ – 5:10 pm')).toBe('2 × 4.3 m² · ₹1,20,000 − ½ ’ok’ – 5:10 pm');
  expect(drawable('काम done ✓ → gate')).toBe('? done ? to gate');
});

it('adds the month-by-month ledger only where it opens and closes on the statement', () => {
  const month = (m: string, before: number, balance: number) => ({ month: m, days: 20, otHours: 0, salary: 500_00, advance: 0, deduction: 0, opening: 0, before, paid: 0, balance });
  const ledger = [month('2026-10', 0, 500_00), month('2026-11', 500_00, 1_000_00)];
  const statement = { opening: 0, lines: [], earned: 1_000_00, taken: 0, closing: 1_000_00 };
  const [table] = monthsTable(ledger, statement, '2026-10-01', '2026-11-30', t);
  if (!table || 'text' in table) throw new Error('no table');
  expect(table.rows.map((r) => r.cells.length)).toEqual([table.head.length, table.head.length]);
  expect(monthsTable(ledger, { ...statement, opening: 500_00 }, '2026-10-05', '2026-11-30', t)).toEqual([]);
  expect(monthsTable(ledger, { ...statement, closing: 500_00 }, '2026-10-01', '2026-10-31', t)).toEqual([]);
});
