import { expect, it } from 'vitest';
import { familyLedger } from '@/lib/labour';
import { familyStatement, salaryStatement, type PersonStatement } from '@/lib/ledger/person-statement';
import { salaryLedger, salaryRow, type SalaryPerson } from '@/lib/wages';

/** Every statement adds up: opening + earned − taken = closing, line by line, and a round off is under ₹1. */
function addsUp(s: PersonStatement) {
  let balance = s.opening;
  for (const l of s.lines) {
    balance += l.earned - l.taken;
    expect(l.balance).toBe(balance);
    if (l.kind === 'round_off') expect(Math.abs(l.earned - l.taken)).toBeLessThan(100);
  }
  expect(balance).toBe(s.closing);
  expect(s.opening + s.earned - s.taken).toBe(s.closing);
}

const staff: SalaryPerson = {
  kind: 'staff', ratePaise: 3_100_000, from: '2026-10-17', to: '2026-12-31', months: [], pf: [],
  pfRates: [], opening: { month: '2026-10-01', amount_paise: 50_000 },
  money: [
    { money_date: '2026-10-20', kind: 'advance', amount_paise: 200_000 },
    { money_date: '2026-11-05', kind: 'payment', amount_paise: 1_000_000 },
    { money_date: '2026-11-06', kind: 'payment', amount_paise: 500_000 },
    { money_date: '2026-11-10', kind: 'deduction', amount_paise: 10_000 },
    { money_date: '2026-11-12', kind: 'returned', amount_paise: 20_000 },
  ],
};

it('closes a staff statement on the slip, for a month, a range starting mid-month, and across months with PF', () => {
  for (const [from, to] of [['2026-11-01', '2026-11-30'], ['2026-11-10', '2026-11-30'], ['2026-10-17', '2026-12-31'], ['2026-10-25', '2026-11-15']] as const) {
    const s = salaryStatement(staff, from, to);
    const row = salaryRow(staff, from, to);
    addsUp(s);
    expect(s.opening).toBe(row.before);
    expect(s.closing).toBe(row.balance);
  }
  const nov = salaryStatement(staff, '2026-11-01', '2026-11-30');
  expect(nov.lines.map((l) => l.kind)).toEqual(['salary', 'pf', 'payment', 'payment', 'deduction', 'returned']);
  expect(nov.lines[0]).toMatchObject({ earned: 3_100_000, to: '2026-11-30', dayPay: undefined });
  expect(nov.lines[1]).toMatchObject({ taken: 372_000, pfRate: 1200 }); // 12% with no rate set
  expect(nov.closing).toBe(salaryLedger(staff).find((m) => m.month === '2026-11')!.balance);
});

it('shows a Skill worker the pay per day typed, never the Setup rate', () => {
  const worker: SalaryPerson = {
    kind: 'worker', ratePaise: 99_999, from: '2026-11-01', to: '2026-11-30', pf: [], pfRates: [],
    months: [{ month: '2026-11-01', days: 20, ot_hours: 4, day_pay_paise: 60_000, salary_paise: 1_230_000 }],
    money: [{ money_date: '2026-11-15', kind: 'advance', amount_paise: 300_000 }],
  };
  const s = salaryStatement(worker, '2026-11-01', '2026-11-30');
  addsUp(s);
  expect(s.lines[0]).toMatchObject({ kind: 'salary', earned: 1_230_000, days: 20, otHours: 4, dayPay: 60_000 });
  expect(JSON.stringify(s)).not.toContain('99999');
  expect(s.closing).toBe(930_000);
});

it('adds a Round off line where the ledger counts under ₹1 as nothing left', () => {
  const p: SalaryPerson = {
    kind: 'worker', ratePaise: 0, from: '2026-11-01', to: '2026-11-30', pf: [], pfRates: [],
    months: [{ month: '2026-11-01', days: 1, ot_hours: 0, salary_paise: 60_050 }],
    money: [{ money_date: '2026-11-30', kind: 'payment', amount_paise: 60_000 }],
  };
  const s = salaryStatement(p, '2026-11-01', '2026-11-30');
  addsUp(s);
  expect(s.closing).toBe(0);
  expect(s.lines.at(-1)).toMatchObject({ kind: 'round_off', taken: 50 });
});

it('gives an empty statement for a period with nothing in it', () => {
  const s = salaryStatement({ ...staff, opening: null, money: [] }, '2026-01-01', '2026-01-31');
  expect(s).toEqual({ opening: 0, lines: [], earned: 0, taken: 0, closing: 0 });
});

it('closes a family statement on its ledger: members\' months, the typed advance, money to the head, an opening inside the range', () => {
  const head = {
    name: 'Ramesh', rates: [{ from_month: '2026-10-01', rate_paise: 60_000 }],
    months: [
      { month: '2026-10-01', present_days: 25, ot_hours: 0, advance_paise: 0, deduction_paise: 0, addition_paise: 0, paid_paise: 0 },
      { month: '2026-11-01', present_days: 26, ot_hours: 8, advance_paise: 200_000, deduction_paise: 0, addition_paise: 0, paid_paise: 0, note: 'Diwali' },
    ],
  };
  const wife = {
    name: 'Sita', rates: [{ from_month: '2026-10-01', rate_paise: 45_000 }],
    months: [{ month: '2026-11-01', present_days: 20.5, ot_hours: 0, advance_paise: 0, deduction_paise: 0, addition_paise: 0, paid_paise: 0 }],
  };
  const money = [
    { money_date: '2026-11-07', kind: 'payment' as const, amount_paise: 1_000_000, method: 'cash' as const, note: '' },
    { money_date: '2026-11-20', kind: 'payment' as const, amount_paise: 500_000, method: 'bank' as const, note: '' },
    { money_date: '2026-11-21', kind: 'returned' as const, amount_paise: 10_000, method: 'cash' as const, note: '' },
  ];
  const opening = { month: '2026-11-01', amount_paise: -30_000 };
  const ledger = familyLedger([head, wife], money, opening);
  const family = { members: [head, wife], money, ledger, opening };

  const nov = familyStatement(family, '2026-11', '2026-11');
  addsUp(nov);
  expect(nov.opening).toBe(ledger.find((m) => m.month === '2026-11')!.before); // October's balance and the opening
  expect(nov.closing).toBe(ledger.find((m) => m.month === '2026-11')!.balance);
  expect(nov.lines.map((l) => [l.kind, l.who])).toEqual([
    ['salary', 'Ramesh'], ['advance', 'Ramesh'], ['salary', 'Sita'], ['payment', undefined], ['payment', undefined], ['returned', undefined],
  ]);
  expect(nov.lines[1]?.note).toBe('Diwali');

  const both = familyStatement(family, '2026-10', '2026-11');
  addsUp(both);
  expect(both.opening).toBe(0);
  expect(both.lines.find((l) => l.kind === 'opening')).toMatchObject({ taken: 30_000 });
  expect(both.closing).toBe(nov.closing);

  const empty = familyStatement(family, '2027-01', '2027-01');
  expect(empty).toMatchObject({ opening: nov.closing, lines: [], closing: nov.closing });
});
