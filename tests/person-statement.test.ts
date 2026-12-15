import { expect, it } from 'vitest';
import { familyLedger } from '@/lib/labour';
import { askedDates, cutsMonth, familyBetween, familyStatement, salaryStatement, skillBetween, type PersonStatement } from '@/lib/ledger/person-statement';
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

/** A family typed from October to December, its opening counted from November, money on real dates, and a last round off. */
function datedFamily() {
  const month = (m: string, days: number, advance = 0) => ({ month: `${m}-01`, present_days: days, ot_hours: 0, advance_paise: advance, deduction_paise: 0, addition_paise: 0, paid_paise: 0 });
  const members = [
    { name: 'Ramesh', rates: [{ from_month: '2026-10-01', rate_paise: 60_000 }], months: [month('2026-10', 25), month('2026-11', 26, 200_000), month('2026-12', 10)] },
    { name: 'Sita', rates: [{ from_month: '2026-10-01', rate_paise: 45_000 }], months: [month('2026-11', 20)] },
  ];
  const money = [
    { money_date: '2026-10-20', kind: 'payment' as const, amount_paise: 1_000_000 },
    { money_date: '2026-11-07', kind: 'payment' as const, amount_paise: 1_500_000 },
    { money_date: '2026-11-20', kind: 'advance' as const, amount_paise: 300_000 },
    // Leaves 50 paise, which the ledger counts as nothing left: rounded off at December's end.
    { money_date: '2026-12-10', kind: 'payment' as const, amount_paise: 0 },
  ];
  const opening = { month: '2026-11-01', amount_paise: -30_000 };
  const left = familyLedger(members, money.slice(0, 3), opening).at(-1)!.balance;
  money[3]!.amount_paise = left - 50;
  return { members, money, opening, ledger: familyLedger(members, money, opening) };
}

it('cuts a family statement to dates: whole months as before, a typed month on its 1st, money on its own date', () => {
  const family = datedFamily();
  const closing = family.ledger.at(-1)!.balance;
  expect(closing).toBe(0);
  // Whole months, one or several, are exactly the month's statement.
  for (const [from, to, a, b] of [['2026-11-01', '2026-11-30', '2026-11', '2026-11'], ['2026-10-01', '2026-11-30', '2026-10', '2026-11'], ['2026-12-01', '2026-12-31', '2026-12', '2026-12']] as const) {
    expect(familyBetween(family, from, to)).toEqual(familyStatement(family, a, b));
  }
  const nov = familyStatement(family, '2026-11', '2026-11');

  // Starting mid-month: that month's salary and typed advance are in the opening.
  const late = familyBetween(family, '2026-11-10', '2026-11-30');
  addsUp(late);
  expect(late.lines.map((l) => [l.date, l.kind])).toEqual([['2026-11-20', 'advance']]);
  expect(late.closing).toBe(nov.closing);

  // Ending mid-month: the whole month's salary is in it.
  const early = familyBetween(family, '2026-11-01', '2026-11-10');
  addsUp(early);
  expect(early.opening).toBe(nov.opening);
  expect(early.lines.map((l) => l.kind)).toEqual(['salary', 'advance', 'salary', 'payment']);

  // One after the other, they chain; so do ranges across months.
  expect(late.opening).toBe(familyBetween(family, '2026-11-01', '2026-11-09').closing);
  const days = ['2026-10-15', '2026-11-07', '2026-11-25', '2026-12-09', '2026-12-10', '2026-12-15'];
  for (let i = 1; i < days.length; i += 1) {
    const next = new Date(Date.parse(days[i - 1]!) + 86_400_000).toISOString().slice(0, 10);
    const range = familyBetween(family, next, days[i]!);
    addsUp(range);
    expect(range.opening).toBe(familyBetween(family, '2026-10-01', days[i - 1]!).closing);
  }

  // All transactions up to today closes on the page's balance: the last round off, dated the month's end, is not lost.
  const all = familyBetween(family, '2026-10-01', '2026-12-15');
  addsUp(all);
  expect(all.closing).toBe(closing);
  expect(all.lines.at(-1)).toMatchObject({ kind: 'round_off', date: '2026-12-15', taken: 50 });
  expect(all.lines.find((l) => l.kind === 'opening')).toMatchObject({ date: '2026-11-01', taken: 30_000 });
  // Once rounded, the days after it open on nothing left.
  expect(familyBetween(family, '2026-12-11', '2026-12-15')).toEqual({ opening: 0, lines: [], earned: 0, taken: 0, closing: 0 });

  // Nothing in the range, and before anything at all.
  expect(familyBetween(family, '2026-11-21', '2026-11-30')).toEqual({ opening: nov.closing, lines: [], earned: 0, taken: 0, closing: nov.closing });
  expect(familyBetween(family, '2026-01-01', '2026-01-31')).toEqual({ opening: 0, lines: [], earned: 0, taken: 0, closing: 0 });
});

it('reads the dates asked for, and says what is wrong with them', () => {
  const ask = (from?: string, to?: string) => askedDates({ from, to }, '2026-10-01', '2026-12-15');
  expect(ask()).toBeNull();
  expect(ask('', '')).toBeNull();
  expect(ask('2026-11-10', '2026-11-20')).toEqual({ from: '2026-11-10', to: '2026-11-20' });
  expect(ask('2026-11-10')).toEqual({ from: '2026-11-10', to: '2026-12-15' });
  expect(ask('', '2026-11-20')).toEqual({ from: '2026-10-01', to: '2026-11-20' });
  expect(ask('2026-11-20', '2026-11-10')?.error).toBe('order');
  expect(ask('2026-11-20', '2026-12-16')?.error).toBe('future');
  expect(ask('2026-02-30', '2026-11-10')?.error).toBe('dates');
  expect(ask('nonsense', '2026-11-10')?.error).toBe('dates');
  expect([cutsMonth('2026-11-01', '2026-11-30'), cutsMonth('2026-11-02', '2026-11-30'), cutsMonth('2026-11-01', '2026-12-15')]).toEqual([false, true, true]);
});

it('cuts a Skill statement to dates by the same rule, PF and opening included, closing on the page', () => {
  const worker: SalaryPerson = {
    kind: 'worker', ratePaise: 99_999, from: '2026-10-01', to: '2026-12-31', pfRates: [],
    pf: [{ from_month: '2026-11-01', cut: true, amount_paise: 50_000 }],
    months: [
      { month: '2026-10-01', days: 20, ot_hours: 0, day_pay_paise: 60_000, salary_paise: 1_200_000 },
      { month: '2026-11-01', days: 25, ot_hours: 4, day_pay_paise: 60_000, salary_paise: 1_530_000 },
      { month: '2026-12-01', days: 5, ot_hours: 0, day_pay_paise: 60_000, salary_paise: 300_000 },
    ],
    money: [
      { money_date: '2026-10-25', kind: 'payment', amount_paise: 1_199_950 }, // 50 paise over: rounded off in October
      { money_date: '2026-11-12', kind: 'advance', amount_paise: 400_000 },
      { money_date: '2026-11-28', kind: 'payment', amount_paise: 700_000 },
      { money_date: '2026-12-05', kind: 'deduction', amount_paise: 20_000 },
    ],
    opening: { month: '2026-11-01', amount_paise: 80_000 },
  };
  const ledger = salaryLedger(worker);
  // A whole month is exactly the month's statement.
  for (const m of ledger) {
    const [from, to] = [`${m.month}-01`, m.month === '2026-11' ? '2026-11-30' : `${m.month}-31`];
    expect(skillBetween(worker, from, to)).toEqual(salaryStatement(worker, from, to));
  }

  const early = skillBetween(worker, '2026-11-01', '2026-11-15');
  addsUp(early);
  expect(early.opening).toBe(80_000); // the opening counts from November
  expect(early.lines.map((l) => [l.kind, l.earned - l.taken])).toEqual([['salary', 1_530_000], ['pf', -50_000], ['advance', -400_000]]);
  const late = skillBetween(worker, '2026-11-16', '2026-11-30');
  addsUp(late);
  expect(late.opening).toBe(early.closing);
  expect(late.lines.map((l) => l.kind)).toEqual(['payment']);
  expect(late.closing).toBe(ledger[1]!.balance);

  // Across months, the opening inside the range is a line of its own.
  const across = skillBetween(worker, '2026-10-26', '2026-12-04');
  addsUp(across);
  expect(across.opening).toBe(skillBetween(worker, '2026-10-01', '2026-10-25').closing);
  expect(across.lines.map((l) => l.kind)).toEqual(['opening', 'salary', 'pf', 'advance', 'payment', 'salary', 'pf']);
  expect(skillBetween(worker, '2026-12-05', '2026-12-15').opening).toBe(across.closing);

  // All transactions up to today: what the page shows as left.
  const all = skillBetween(worker, '2026-10-01', '2026-12-15');
  addsUp(all);
  expect(all.closing).toBe(salaryRow(worker, '2026-12-01', '2026-12-31').balance);
  expect(JSON.stringify(all)).not.toContain('99999');
});
