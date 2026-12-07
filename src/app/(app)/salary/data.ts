import type { createClient } from '@/lib/supabase/server';
import { daysInMonth, staffSalaryUntil, type PersonKind, type PfRate, type PfSwitch, type SalaryMoney, type SalaryOpening, type SalaryPerson, type TypedMonth } from '@/lib/wages';
import { allRows } from '../labour/data';

type Db = Awaited<ReturnType<typeof createClient>>;

export interface SalaryParty {
  id: string;
  name: string;
  kind: PersonKind;
  phone: string;
  rate_paise: number | null;
  is_active: boolean;
  created_at: string;
  /** Staff: the day they earn from, when it was before they were added here. */
  pay_from: string | null;
  /** The day they left: a staff salary counts up to it. */
  left_on: string | null;
  /** Staff: an AJAX machine operator, on the Operators tab instead of Staff. */
  is_operator: boolean;
}

/** The Salary tabs: staff, AJAX machine operators (staff with the tick, shown only in the firm that runs the machines) and skill workers. */
export type SalaryTab = 'staff' | 'operator' | 'worker';
export const TAB_PATH: Record<SalaryTab, string> = { staff: '/salary', operator: '/salary/operators', worker: '/salary/labour' };
export const TAB_LABEL: Record<SalaryTab, string> = { staff: 'salary.staff', operator: 'salary.operators', worker: 'salary.labour' };
/** Whether a person is listed (and paid) on a tab: each person on exactly one. */
export const onTab = (p: { kind: string; is_operator: boolean }, tab: SalaryTab) =>
  tab === 'operator' ? p.kind === 'staff' && p.is_operator : p.kind === tab && !p.is_operator;
/** The tabs shown while working in a firm: Operators only in the one that runs the machines. */
export const shownTabs = (runsLabour: boolean): SalaryTab[] => (runsLabour ? ['staff', 'operator', 'worker'] : ['staff', 'worker']);
export type MoneyLine = SalaryMoney & { id: string; party_id: string; method: 'cash' | 'bank' | null; note: string; entry_id: string | null };

const endOfMonth = (date: string) => `${date.slice(0, 7)}-${String(daysInMonth(date)).padStart(2, '0')}`;

/**
 * Every worker and staff member (or one), with their typed months, money lines and PF switches. The daily report's
 * attendance is not read here: it is the site's day, not anyone's pay.
 */
export async function loadSalaryPeople(db: Db, today: string, id?: string, thisMonth = false) {
  const one = (column: string): [string, string] | undefined => (id ? [column, id] : undefined);
  const [parties, months, money, pf, pfRates, openings] = await Promise.all([
    allRows<Omit<SalaryParty, 'kind'> & { kind: string; staff_list?: string }>(db, 'parties', ['name', 'id'], one('id')),
    allRows<TypedMonth & { party_id: string }>(db, 'salary_months', ['month', 'id'], one('party_id')),
    allRows<MoneyLine>(db, 'salary_money', ['money_date', 'created_at'], one('party_id')),
    allRows<PfSwitch & { party_id: string }>(db, 'salary_pf', ['from_month'], one('party_id')),
    allRows<PfRate>(db, 'pf_rates', ['from_date']),
    allRows<SalaryOpening & { party_id: string; note: string }>(db, 'salary_openings', ['party_id'], one('party_id')),
  ]);
  const of = <T extends { party_id: string }>(rows: T[], partyId: string) => rows.filter((r) => r.party_id === partyId);
  // Staff kept for the daily report only (the supervisor's rate) are not paid from here (owner decision 2026-12-07).
  return parties.filter((p): p is SalaryParty => (p.kind === 'worker' || p.kind === 'staff') && p.staff_list !== 'report').map((p) => {
    const mine = { months: of(months, p.id), money: of(money, p.id), pf: of(pf, p.id) };
    const dates = [...mine.months.map((m) => m.month), ...mine.money.map((m) => m.money_date)].sort();
    // Staff earn from the day they were added (or first paid); while active, to the end of this month.
    const from = [dates[0], p.kind === 'staff' ? p.pay_from ?? p.created_at.slice(0, 10) : undefined].filter((d): d is string => !!d).sort()[0] ?? today;
    // Someone who left still has money lines after it (the final payment), so their account runs to whichever is later.
    const to = p.is_active && p.kind === 'staff' ? endOfMonth(today) : endOfMonth([dates.at(-1) ?? from, p.left_on ?? from].sort().at(-1)!);
    const opening = openings.find((o) => o.party_id === p.id) ?? null;
    // A fixed salary counts to the end of last month unless this month is asked for (see salaryCountsUntil).
    const salaryUntil = p.kind === 'staff' ? staffSalaryUntil(today, thisMonth, p.left_on) : undefined;
    const person: SalaryPerson = { kind: p.kind, ratePaise: Number(p.rate_paise ?? 0), from, to, salaryUntil, ...mine, pfRates, opening };
    return { ...p, person, money: mine.money, opening };
  });
}
