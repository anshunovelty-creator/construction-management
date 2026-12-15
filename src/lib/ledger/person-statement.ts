import { labourLedger, type LabourMoney, type LabourMonth, type LabourOpening, type LabourRate, type LedgerMonth } from '@/lib/labour';
import type { Paise } from '@/lib/money';
import { monthParts, pfRate, pfTyped, salaryFigures, salaryLedger, salaryPeriod, salaryRow, type SalaryPerson } from '@/lib/wages';

/**
 * One line of a worker's, staff member's or labour family's statement, for the shared PDF. `earned` adds to what we
 * still have to pay them, `taken` (paid, advanced, cut) takes from it. Nothing here is a new sum: the lines are the
 * parts the existing ledgers (salaryRow, familyLedger) add up, and a Round off line carries their under-₹1 rounding,
 * so the statement always closes on the same figure as the page.
 */
export interface PersonLine {
  date: string;
  kind: 'salary' | 'pf' | 'addition' | 'advance' | 'deduction' | 'payment' | 'returned' | 'opening' | 'round_off';
  earned: Paise;
  taken: Paise;
  /** A family member's name, on their own month's lines. */
  who?: string;
  /** Salary lines: the last day the salary is for, the days and OT hours, and the pay per day (never a worker's Setup rate). */
  to?: string;
  days?: number;
  otHours?: number;
  dayPay?: Paise;
  /** PF lines: the rate in basis points. */
  pfRate?: number;
  note?: string;
  method?: string | null;
}

export interface PersonStatement {
  /** Above zero we still had to pay them, below zero they had been paid extra. */
  opening: Paise;
  lines: (PersonLine & { balance: Paise })[];
  earned: Paise;
  taken: Paise;
  closing: Paise;
}

type Money = LabourMoney & { note?: string; method?: string | null };

const moneyLine = (m: Money): PersonLine => ({
  date: m.money_date,
  kind: m.kind,
  // Handed back: that much less was paid, so it adds to what is left.
  earned: m.kind === 'returned' ? Number(m.amount_paise) : 0,
  taken: m.kind === 'returned' ? 0 : Number(m.amount_paise),
  note: m.note || undefined,
  method: m.method,
});

/** Running balances, and a Round off line wherever the ledger's own figure differs (it rounds under ₹1 to nothing). */
function settle(opening: Paise, groups: { lines: PersonLine[]; close: Paise; date: string }[]): PersonStatement {
  const lines: PersonStatement['lines'] = [];
  let balance = opening;
  let earned = 0;
  let taken = 0;
  for (const group of groups) {
    for (const line of [...group.lines].sort((a, b) => a.date.localeCompare(b.date))) {
      balance += line.earned - line.taken;
      earned += line.earned;
      taken += line.taken;
      lines.push({ ...line, balance });
    }
    const diff = group.close - balance;
    if (diff !== 0) {
      balance = group.close;
      earned += Math.max(diff, 0);
      taken += Math.max(-diff, 0);
      lines.push({ date: group.date, kind: 'round_off', earned: Math.max(diff, 0), taken: Math.max(-diff, 0), balance });
    }
  }
  return { opening, lines, earned, taken, closing: balance };
}

/**
 * A staff member's or Skill worker's statement for from–to, closing on what their slip shows (salaryRow): each month
 * part's salary and PF, then every advance, deduction, payment and hand-back dated in it.
 */
export function salaryStatement(p: SalaryPerson & { money: Money[] }, from: string, to: string): PersonStatement {
  const row = salaryRow(p, from, to);
  const lines: PersonLine[] = [];
  const [a0, b0] = [from > p.from ? from : p.from, to < p.to ? to : p.to];
  for (const [a, b] of a0 <= b0 ? monthParts(a0, b0) : []) {
    const f = salaryFigures({ ...p, money: [] }, a, b);
    // A worker's pay per day is what was typed for the month; their Setup rate is the daily report's price, never shown.
    const typed = p.kind === 'worker' ? p.months.find((m) => m.month >= a && m.month <= b) : undefined;
    if (f.salary) lines.push({ date: a, to: b, kind: 'salary', earned: f.salary, taken: 0, days: f.days, otHours: f.otHours, dayPay: Number(typed?.day_pay_paise ?? 0) || undefined });
    // A typed PF amount has no rate to show.
    if (f.pf) lines.push({ date: a, kind: 'pf', earned: 0, taken: f.pf, pfRate: pfTyped(p.pf, a.slice(0, 7)) === null ? pfRate(p.pfRates, a.slice(0, 7)) : undefined });
  }
  lines.push(...p.money.filter((m) => m.money_date >= from && m.money_date <= to).map(moneyLine));
  return settle(row.before, [{ lines, close: row.balance, date: to }]);
}

/**
 * A labour family's statement for the months from–to ("2026-11"), closing on its ledger (familyLedger): each member's
 * month as typed (salary, old additions, deductions and paid, the typed advance), then the money given to the head.
 */
export function familyStatement(
  family: { members: { name: string; months: LabourMonth[]; rates: LabourRate[] }[]; money: Money[]; ledger: LedgerMonth[]; opening?: LabourOpening | null },
  fromMonth: string,
  toMonth: string,
): PersonStatement {
  const { ledger } = family;
  const opening = ledger.find((m) => m.month === fromMonth)?.before ?? ledger.filter((m) => m.month < fromMonth).at(-1)?.balance ?? 0;
  const members = family.members.map((m) => ({ name: m.name, ledger: labourLedger(m.months, m.rates) }));
  const groups = ledger.filter((m) => m.month >= fromMonth && m.month <= toMonth).map((m) => {
    const start = `${m.month}-01`;
    const lines: PersonLine[] = [];
    // The first month's opening balance is already in the statement's opening.
    if (m.month !== fromMonth && m.opening) lines.push({ date: start, kind: 'opening', earned: Math.max(m.opening, 0), taken: Math.max(-m.opening, 0) });
    for (const member of members) {
      const l = member.ledger.find((x) => x.month === m.month);
      if (!l) continue;
      const who = members.length > 1 ? member.name : undefined;
      if (l.salary) lines.push({ date: start, kind: 'salary', earned: l.salary, taken: 0, who, days: l.days, otHours: l.otHours, dayPay: l.rate || undefined });
      if (l.addition) lines.push({ date: start, kind: 'addition', earned: l.addition, taken: 0, who });
      if (l.deduction) lines.push({ date: start, kind: 'deduction', earned: 0, taken: l.deduction, who });
      if (l.advance) lines.push({ date: start, kind: 'advance', earned: 0, taken: l.advance, who, note: l.note || undefined });
      if (l.paid) lines.push({ date: start, kind: 'payment', earned: 0, taken: l.paid, who });
    }
    lines.push(...family.money.filter((x) => x.money_date.slice(0, 7) === m.month).map(moneyLine));
    const end = new Date(Date.UTC(Number(m.month.slice(0, 4)), Number(m.month.slice(5, 7)), 0)).toISOString().slice(0, 10);
    return { lines, close: m.balance, date: end };
  });
  return settle(opening, groups);
}

/**
 * A statement of every month cut to from–to dates (owner decision 2026-12-15). What is typed for a whole month is dated
 * the 1st of it, so a range starting mid-month has that month's salary in its opening, and one ending mid-month has all
 * of it. An opening balance counted from the 1st that `from` is, is in the opening, as when a month is shown.
 */
function between(s: PersonStatement, from: string, to: string): PersonStatement {
  // A round off belongs to the line it rounds, though dated the month's end, so a range up to that line closes rounded too.
  let last = '';
  const lines = s.lines.map((l) => ({ l, at: l.kind === 'round_off' ? last : (last = l.date) }));
  const before = lines.filter(({ l, at }) => at < from || (l.kind === 'opening' && at === from));
  const opening = before.at(-1)?.l.balance ?? s.opening;
  const shown = lines.slice(before.length).filter(({ at }) => at <= to).map(({ l }) => (l.date > to ? { ...l, date: to } : l));
  const sum = (key: 'earned' | 'taken') => shown.reduce((n, l) => n + l[key], 0);
  return { opening, lines: shown, earned: sum('earned'), taken: sum('taken'), closing: shown.at(-1)?.balance ?? opening };
}

/** A labour family's statement for from–to dates; whole months give what familyStatement gives. */
export const familyBetween = (family: Parameters<typeof familyStatement>[0], from: string, to: string): PersonStatement =>
  between(familyStatement(family, '0', '9'), from, to);

/**
 * A Skill worker's statement for from–to dates, built from their months as the ledger carries them; a whole month gives
 * what salaryStatement gives. Not for staff: their fixed salary is shared by day, and salaryStatement does that.
 */
export function skillBetween(p: SalaryPerson & { money: Money[] }, from: string, to: string): PersonStatement {
  return between(settle(0, salaryLedger(p).map((m) => {
    const { from: start, to: end } = salaryPeriod({ month: m.month }, to);
    const lines = salaryStatement(p, start, end).lines.filter((l) => l.kind !== 'round_off');
    if (m.opening) lines.unshift({ date: start, kind: 'opening', earned: Math.max(m.opening, 0), taken: Math.max(-m.opening, 0), balance: 0 });
    return { lines, close: m.balance, date: end };
  })), from, to);
}

/** The dates a ledger is asked for: none (null), from–to (an empty From is the first entry, an empty To today), or what is wrong with them. */
export function askedDates(q: { from?: string; to?: string }, first: string, today: string): { from: string; to: string; error?: 'dates' | 'order' | 'future' } | null {
  if (!q.from && !q.to) return null;
  const to = q.to || today;
  const from = q.from || (first < to ? first : to);
  const real = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d);
  const error = !real(from) || !real(to) ? 'dates' : to > today ? 'future' : from > to ? 'order' : undefined;
  return { from, to, error };
}

/** Whether from–to starts or ends inside a month. */
export const cutsMonth = (from: string, to: string): boolean => !from.endsWith('-01') || to !== salaryPeriod({ month: to.slice(0, 7) }, to).to;
