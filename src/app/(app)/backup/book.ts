import type { getTranslations } from 'next-intl/server';
import type { Workbook, Worksheet } from 'exceljs';
import { clientLines, vendorLines, type ClientRow, type LedgerLine, type VendorRow } from '@/lib/ledger/party-lines';
import { buildStatement } from '@/lib/ledger/statement';
import { familyStatement, salaryStatement, type PersonStatement } from '@/lib/ledger/person-statement';
import { personPdf } from '@/components/ledger-pdf/person';
import { passbook, stockLines, stockRegister, usedNote, valueOf, type Used } from '@/lib/stock';
import { holdings } from '../assets/held';
import { loadFamilies } from '../labour/data';
import { loadSalaryPeople, onTab, TAB_LABEL, type SalaryTab } from '../salary/data';
import type { ArrivalRow } from '../stock/arrivals';
import type { Names } from '@/lib/ledger/plain';
import { roundOffSmall } from '@/lib/money';
import { gstLeft } from '@/lib/tax';
import type { createClient } from '@/lib/supabase/server';
import { sheetNames } from '@/lib/workbook';
import { lineName, loadAccounts, loadOtherDues, loadUnpaid, type MoneyRow } from '../bankbook/data';
import { loadLenders } from '../borrowed/data';
import { linked, loadDues, loadLinks, type FirmRow } from '../between/data';
import { showDate, todayInIndia } from '../entries/data';
import { allRows } from '../labour/data';
import { loadFirmClients, loadFirmParties } from '../party/shared';

type Db = Awaited<ReturnType<typeof createClient>>;
type T = Awaited<ReturnType<typeof getTranslations>>;
interface TaxBill { entry_id: string; serial: string; entry_type: 'vendor_bill' | 'client_bill'; entry_date: string; reference: string; party_id: string | null; counter_firm_id: string | null; base_paise: number | string }
type GstBill = TaxBill & { gst_paise: number | string };
type TdsBill = TaxBill & { section: string; rate_bp: number; tds_paise: number | string };
interface TaxPaid { account: string; month: string | null; amount_paise: number | string }
interface WorkRow { site_id: string; work_date: string; activity: string; location: string | null; quantity: number | string; unit_id: string | null; rate_paise: number | string; amount_paise: number | string }
interface DayRow { id: string; site_id: string; work_date: string; party_id: string; present: boolean; half_day: boolean; ot_hours: number | string; amount_paise: number | string | null }
interface CostRow { site_id: string; work_date: string; description: string; quantity: number | string | null; rate_paise: number | string | null; amount_paise: number | string; entry_id: string | null; on_bill: boolean }
type UseRow = Used & { id: string; remark: string; mix_name: string; rate_paise: number | string | null };
interface Firm { id: string; code: string; name: string; runs_labour: boolean }

// Rupees with Indian grouping (12,34,567.00). Every amount written is zero or more; which way it goes is said in words.
const RUPEES = '[>=10000000]"₹"#\\,##\\,##\\,##0.00;[>=100000]"₹"#\\,##\\,##0.00;"₹"#,##0.00';
const RED = 'FFC62828';
const GREEN = 'FF2E7D32';
const BLUE = 'FF1F4FD8';
const SHADE = 'FFEEF1F8';
const rupees = (paise: number) => Math.abs(paise) / 100;
const said = (paise: number) => `₹${rupees(paise).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const quote = (text: string) => `"${text.replace(/"/g, '""')}"`;

/**
 * The backup anyone can read (owner decision 2026-12-05): one Excel book, as the app shows things, with names and words
 * instead of ids. Contents, then per firm a Summary (parties, clients, our other firms, bank and cash) where every name
 * opens its own sheet: a party's or client's statement as on the Ledger page, an account's bankbook, an account between
 * firms. Each sheet has a link back. If the app is ever down, the business can carry on from this file.
 */
export async function buildBook(db: Db, t: T, names: Names): Promise<ArrayBuffer> {
  const today = todayInIndia();
  const [{ data: firmData }, accounts, links, dues, unpaid, salaryPeople, families, arrived, used, { data: materialData }] = await Promise.all([
    db.from('firms').select('id, code, name, runs_labour').order('name'), loadAccounts(db), loadLinks(db), loadDues(db), loadUnpaid(db),
    loadSalaryPeople(db, today), loadFamilies(db),
    allRows<ArrivalRow>(db, 'stock_in_rows', ['entry_date', 'id']),
    allRows<UseRow>(db, 'material_use', ['use_date', 'created_at']),
    db.from('materials').select('id, name, unit:units(name)').returns<{ id: string; name: string; unit: { name: string } | null }[]>(),
  ]);
  const [work, days, staffDays, costs, notes, { data: unitData }, staffParties] = await Promise.all([
    allRows<WorkRow>(db, 'work_done', ['work_date', 'created_at']),
    allRows<DayRow>(db, 'labour_day', ['work_date', 'created_at']),
    allRows<{ labour_day_id: string; amount_paise: number | string }>(db, 'labour_day_staff', ['labour_day_id']),
    allRows<CostRow>(db, 'other_cost', ['work_date', 'created_at']),
    allRows<{ site_id: string; work_date: string; note: string }>(db, 'report_note', ['work_date']),
    db.from('units').select('id, name'),
    // Every staff record, also those kept for the daily report only (not on Salary), so their days count as staff.
    allRows<{ id: string }>(db, 'parties', ['id'], ['kind', 'staff']),
  ]);
  const [assetIn, assetMoves] = await Promise.all([
    allRows<ArrivalRow>(db, 'asset_in_rows', ['entry_date', 'id']),
    allRows<{ material_id: string; from_site_id: string; to_site_id: string; quantity: number | string; move_date: string; note: string }>(db, 'asset_moves', ['move_date', 'created_at']),
  ]);
  const labourFirmName = (firmData ?? []).find((f) => f.runs_labour)?.name ?? null;

  // Salary: every staff member, operator and Skill worker with anything on their ledger, closing on what is left today
  // (a fixed salary counts to the end of last month, as on Pay salaries).
  const salaryTabs: SalaryTab[] = ['staff', 'operator', 'worker'];
  const people = salaryTabs.map((tab) => ({
    tab,
    list: salaryPeople.filter((p) => onTab(p, tab)).map((p) => ({ p, s: salaryStatement({ ...p.person, money: p.money }, p.person.from, p.person.to) }))
      .filter(({ s }) => s.lines.length > 0 || s.opening !== 0),
  }));
  // Labour payment: each family from its first month to its last.
  const gangs = families.filter((f) => f.ledger.length > 0).map((f) => ({
    f,
    name: f.members.length === 1 ? f.head.name : t('labour.familyOf', { name: f.head.name }),
    s: familyStatement(f, f.ledger[0]!.month, f.ledger.at(-1)!.month),
  }));
  // Stock: what arrived and was used at each site, all time.
  const material = new Map((materialData ?? []).map((m) => [m.id, m]));
  const materialName = (id: string) => material.get(id)?.name ?? '';
  const unitOf = (id: string) => material.get(id)?.unit?.name ?? '';
  const stockSites = [...new Set([...arrived.map((r) => r.site_id), ...used.map((r) => r.site_id)])]
    .map((id) => ({ id, name: names.sites.get(id) ?? '' })).sort((a, b) => a.name.localeCompare(b.name));
  const firms = (firmData ?? []) as Firm[];

  // Everything each firm needs, loaded together.
  const loaded = await Promise.all(firms.map(async (firm) => {
    const [parties, clients, vendorRows, clientRows, moneyRows, pairRows, otherDues, lenders, gst, tds, taxPaid] = await Promise.all([
      loadFirmParties(db, firm.id), loadFirmClients(db, firm.id),
      allRows<VendorRow>(db, 'party_rows', ['entry_date', 'serial'], ['firm_id', firm.id]),
      allRows<ClientRow>(db, 'client_rows', ['entry_date', 'serial'], ['firm_id', firm.id]),
      allRows<MoneyRow>(db, 'money_rows', ['money_account_id', 'position'], ['firm_id', firm.id]),
      allRows<FirmRow>(db, 'firm_rows', ['counter_firm_id', 'position'], ['firm_id', firm.id]),
      loadOtherDues(db, firm.id, today), loadLenders(db, firm.id),
      allRows<GstBill>(db, 'gst_rows', ['entry_date', 'serial'], ['firm_id', firm.id]),
      allRows<TdsBill>(db, 'tds_rows', ['entry_date', 'serial'], ['firm_id', firm.id]),
      allRows<TaxPaid>(db, 'tax_rows', ['entry_date', 'serial'], ['firm_id', firm.id]),
    ]);
    const group = <R>(rows: R[], by: (r: R) => string | null | undefined) => {
      const map = new Map<string, R[]>();
      for (const r of rows) { const k = by(r); if (k) map.set(k, [...(map.get(k) ?? []), r]); }
      return map;
    };
    return {
      firm,
      parties, clients, otherDues, lenders, gst, tds, taxPaid,
      vendor: group(vendorRows, (r) => r.party_id),
      client: group(clientRows, (r) => r.party_id),
      money: group(moneyRows, (r) => r.money_account_id),
      pairs: group(pairRows, (r) => r.counter_firm_id),
      accounts: accounts.filter((a) => a.firm_id === firm.id && (a.is_active || a.balance !== 0)),
      others: firms.filter((o) => o.id !== firm.id && linked(links, firm.id, o.id)),
    };
  }));

  // Every sheet's name is settled first, so links can point at sheets not made yet.
  const wanted: string[] = ['Contents'];
  const key = (...bits: string[]) => bits.join('|');
  const slot = new Map<string, number>();
  const want = (k: string, name: string) => { slot.set(k, wanted.length); wanted.push(name); };
  slot.set('Contents', 0);
  for (const f of loaded) {
    const code = f.firm.code || f.firm.name.slice(0, 4);
    want(key('summary', f.firm.id), `${code} Summary`);
    for (const p of f.parties) if (f.vendor.has(p.id)) want(key('party', f.firm.id, p.id), `${code} ${p.name}`);
    for (const c of f.clients) if (f.client.has(c.id)) want(key('client', f.firm.id, c.id), `${code} ${c.name}`);
    for (const o of f.others) if (f.pairs.has(o.id)) want(key('pair', f.firm.id, o.id), `${code} with ${o.code || o.name}`);
    for (const a of f.accounts) want(key('account', a.id), `${code} ${a.name}`);
    want(key('gst', f.firm.id), `${code} GST`);
    want(key('tds', f.firm.id), `${code} TDS`);
  }
  want('salary', 'Salary');
  for (const { list } of people) for (const { p } of list) want(key('person', p.id), `Salary ${p.name}`);
  if (gangs.length > 0) want('labour', 'Labour payment');
  for (const g of gangs) want(key('family', g.f.head.id), `Labour ${g.f.head.name}`);
  // Daily reports: every site with anything typed on a day.
  const reportSites = [...new Set([...work, ...used, ...days, ...costs, ...notes].map((r) => r.site_id))]
    .map((id) => ({ id, name: names.sites.get(id) ?? '' })).sort((a, b) => a.name.localeCompare(b.name));
  if (reportSites.length > 0) want('reports', 'Daily reports');
  for (const site of reportSites) want(key('report', site.id), `Report ${site.name}`);
  want('stock', 'Stock');
  if (assetIn.length > 0 || assetMoves.length > 0) want('assets', 'Assets');
  for (const site of stockSites) want(key('site', site.id), `Stock ${site.name}`);
  const named = sheetNames(wanted);
  const sheetOf = (k: string) => (slot.has(k) ? named[slot.get(k)!]! : undefined);

  const { default: ExcelJS } = await import('exceljs');
  const book: Workbook = new ExcelJS.Workbook();
  book.creator = 'Construction Ledger';

  // ---- Small helpers for a readable sheet ----
  const title = (ws: Worksheet, text: string, sub?: string) => {
    ws.addRow([text]).font = { bold: true, size: 16 };
    if (sub) ws.addRow([sub]).font = { color: { argb: 'FF555555' } };
  };
  /** Puts `text` in the last row's cell, as a link to `sheet` when there is one. */
  const goTo = (ws: Worksheet, text: string, sheet: string | undefined, column = 1) => {
    const cell = ws.lastRow!.getCell(column);
    if (!sheet) { cell.value = text; return; }
    // A HYPERLINK formula rather than a cell link: Excel writes those as web links, which phones and Google Sheets do not follow.
    cell.value = { formula: `HYPERLINK(${quote(`#'${sheet.replace(/'/g, "''")}'!A1`)},${quote(text)})`, result: text };
    cell.font = { color: { argb: BLUE }, underline: true };
  };
  const back = (ws: Worksheet, firm: Firm) => {
    ws.addRow(['']);
    goTo(ws, `← Back to ${firm.name} summary`, sheetOf(key('summary', firm.id)));
    ws.addRow([]);
  };
  const head = (ws: Worksheet, columns: string[]) => {
    const row = ws.addRow(columns);
    row.font = { bold: true };
    row.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: SHADE } }; c.border = { bottom: { style: 'thin' } }; });
    return row.number;
  };
  const money = (ws: Worksheet, rowNumber: number, columns: number[], color?: string) => {
    const row = ws.getRow(rowNumber);
    for (const n of columns) {
      const c = row.getCell(n);
      c.numFmt = RUPEES;
      if (color && typeof c.value === 'number' && c.value !== 0) c.font = { ...(c.font ?? {}), color: { argb: color } };
    }
  };
  const widths = (ws: Worksheet, list: number[]) => list.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  const dateCell = (ymd: string) => new Date(`${ymd}T00:00:00Z`);
  const dates = (ws: Worksheet, column: number) => { ws.getColumn(column).numFmt = 'd mmm yyyy'; };
  const totalRow = (ws: Worksheet, values: unknown[]) => {
    const row = ws.addRow(values);
    row.font = { bold: true };
    row.eachCell((c) => { c.border = { top: { style: 'thin' } }; });
    return row.number;
  };
  const words = (ws: Worksheet, text: string, good: boolean | null) => {
    ws.addRow([text]).font = { bold: true, size: 12, color: good === null ? undefined : { argb: good ? GREEN : RED } };
  };

  // ---- Contents ----
  const contents = book.addWorksheet(named[0]!);
  title(contents, 'Construction Ledger: backup', `Taken on ${showDate(today)}. Every amount is as the app showed it that day.`);
  contents.addRow([]);
  for (const line of [
    'How to use this file:',
    '• Click a firm below to open its summary: its parties, clients, our other firms, and bank and cash.',
    '• On a summary, click any name to open its ledger. Each ledger has a link at the top to go back.',
    '• Red is money we pay, green is money we get.',
  ]) contents.addRow([line]).font = line.endsWith(':') ? { bold: true } : {};
  contents.addRow([]);
  head(contents, ['Firm', 'Parties', 'Clients', 'Bank and cash accounts']);
  for (const f of loaded) {
    contents.addRow(['', f.parties.length, f.clients.length, f.accounts.length]);
    goTo(contents, f.firm.name, sheetOf(key('summary', f.firm.id)));
  }
  contents.addRow([]);
  head(contents, ['Also in this file', 'What it has']);
  contents.addRow(['', 'Every staff member, operator and worker: what is left to pay, and each one\'s ledger']);
  goTo(contents, 'Salary', sheetOf('salary'));
  if (gangs.length > 0) {
    contents.addRow(['', 'Every family: what is left to pay, and each family\'s ledger']);
    goTo(contents, 'Labour payment', sheetOf('labour'));
  }
  if (reportSites.length > 0) {
    contents.addRow(['', 'Every site\'s daily reports: work done, material used, labour, other costs and the day\'s profit or loss']);
    goTo(contents, 'Daily reports', sheetOf('reports'));
  }
  contents.addRow(['', 'What is at each site: arrived, used and left, and each site\'s day-by-day movement']);
  goTo(contents, 'Stock', sheetOf('stock'));
  if (sheetOf('assets')) {
    contents.addRow(['', 'Company assets: where each one is now and what it is worth, every arrival and every move between sites']);
    goTo(contents, 'Assets', sheetOf('assets'));
  }
  widths(contents, [48, 12, 12, 24]);

  // ---- Each firm ----
  for (const f of loaded) {
    const { firm } = f;
    const ws = book.addWorksheet(sheetOf(key('summary', firm.id))!);
    title(ws, firm.name, `Summary on ${showDate(today)} · click a name to open its ledger`);
    ws.addRow([]);
    goTo(ws, '← All firms (Contents)', named[0]);

    // Parties: what we pay.
    ws.addRow([]);
    ws.addRow(['Parties (we pay)']).font = { bold: true, size: 13 };
    head(ws, ['Party', 'Total to pay', 'Paid', 'Remaining to pay', 'Extra paid', 'Status', 'Last payment']);
    let pTotal = 0, pPaid = 0, pLeft = 0, pExtra = 0;
    for (const p of f.parties) {
      const left = Math.max(p.f.balance, 0), extra = Math.max(-p.f.balance, 0);
      pTotal += p.f.total; pPaid += p.f.paid; pLeft += left; pExtra += extra;
      const row = ws.addRow(['', rupees(p.f.total), rupees(p.f.paid), rupees(left), rupees(extra), t(`party.statuses.${p.f.status}`), p.f.lastPayment ? dateCell(p.f.lastPayment) : '']);
      goTo(ws, p.name, sheetOf(key('party', firm.id, p.id)));
      money(ws, row.number, [2, 3]); money(ws, row.number, [4], RED); money(ws, row.number, [5], GREEN);
      row.getCell(7).numFmt = 'd mmm yyyy';
    }
    if (f.parties.length === 0) ws.addRow(['No parties yet']).font = { italic: true };
    else { const n = totalRow(ws, ['Total', rupees(pTotal), rupees(pPaid), rupees(pLeft), rupees(pExtra)]); money(ws, n, [2, 3]); money(ws, n, [4], RED); money(ws, n, [5], GREEN); }

    // Clients: what we receive.
    ws.addRow([]);
    ws.addRow(['Clients (we receive)']).font = { bold: true, size: 13 };
    head(ws, ['Client', 'Total billed', 'Received', 'Remaining to receive', 'Extra received', 'Status', 'Last receipt']);
    let cTotal = 0, cGot = 0, cLeft = 0, cExtra = 0;
    for (const c of f.clients) {
      const left = Math.max(c.f.balance, 0), extra = Math.max(-c.f.balance, 0);
      cTotal += c.f.total; cGot += c.f.paid; cLeft += left; cExtra += extra;
      const row = ws.addRow(['', rupees(c.f.total), rupees(c.f.paid), rupees(left), rupees(extra), t(`client.statuses.${c.f.status}`), c.f.lastPayment ? dateCell(c.f.lastPayment) : '']);
      goTo(ws, c.name, sheetOf(key('client', firm.id, c.id)));
      money(ws, row.number, [2, 3, 5]); money(ws, row.number, [4], GREEN);
      row.getCell(7).numFmt = 'd mmm yyyy';
    }
    if (f.clients.length === 0) ws.addRow(['No clients yet']).font = { italic: true };
    else { const n = totalRow(ws, ['Total', rupees(cTotal), rupees(cGot), rupees(cLeft), rupees(cExtra)]); money(ws, n, [2, 3, 5]); money(ws, n, [4], GREEN); }

    // Our other firms: one running account per pair.
    if (f.others.length > 0) {
      ws.addRow([]);
      ws.addRow(['Our other firms']).font = { bold: true, size: 13 };
      head(ws, ['Firm', 'We owe them', 'They owe us']);
      for (const o of f.others) {
        const due = dues.get(`${firm.id}/${o.id}`) ?? 0;
        const row = ws.addRow(['', rupees(Math.max(-due, 0)), rupees(Math.max(due, 0))]);
        goTo(ws, o.name, sheetOf(key('pair', firm.id, o.id)));
        money(ws, row.number, [2], RED); money(ws, row.number, [3], GREEN);
      }
    }

    // Also to pay, as the Bankbook's Pay list has it.
    const unpaidSum = (kind: 'cost' | 'service') => unpaid.filter((u) => u.kind === kind && !u.onBill).reduce((sum, u) => sum + u.amount, 0);
    const also = [
      { name: t('payList.also.salary'), note: t('payList.also.allFirms'), amount: f.otherDues.salary },
      ...(firm.runs_labour ? [{ name: t('payList.also.labour'), amount: f.otherDues.wages }, { name: t('payList.also.service'), amount: unpaidSum('service') }] : []),
      { name: t('payList.also.costs'), note: t('payList.also.allSites'), amount: unpaidSum('cost') },
      { name: t('payList.also.gst'), amount: f.otherDues.gst },
      { name: t('payList.also.tds'), amount: f.otherDues.tds },
      { name: t('payList.also.pf'), note: t('payList.also.allFirms'), amount: f.otherDues.pf },
      ...f.lenders.filter((l) => l.left > 0).map((l) => ({ name: `${t('payList.also.borrowed')}: ${l.name}`, note: `Borrowed ${said(l.borrowed)}, returned ${said(l.returned)}`, amount: l.left })),
    ].filter((a) => a.amount > 0);
    if (also.length > 0) {
      ws.addRow([]);
      ws.addRow(['Also to pay']).font = { bold: true, size: 13 };
      head(ws, ['What', 'To pay', 'Note']);
      for (const a of also) { const row = ws.addRow([a.name, rupees(a.amount), a.note ?? '']); money(ws, row.number, [2], RED); }
    }

    // Bank and cash.
    ws.addRow([]);
    ws.addRow(['Bank and cash']).font = { bold: true, size: 13 };
    head(ws, ['Account', 'Kind', 'Balance now']);
    for (const a of f.accounts) {
      const row = ws.addRow(['', a.kind === 'bank' ? 'Bank' : 'Cash', rupees(a.balance), a.balance < 0 ? 'overdrawn' : '']);
      goTo(ws, a.name, sheetOf(key('account', a.id)));
      money(ws, row.number, [3], a.balance < 0 ? RED : undefined);
    }
    if (f.accounts.length === 0) ws.addRow(['No bank or cash accounts']).font = { italic: true };

    // GST and TDS, as on their pages.
    const gstSum = (type: TaxBill['entry_type']) => f.gst.filter((r) => r.entry_type === type).reduce((sum, r) => sum + Number(r.gst_paise), 0);
    const paidOf = (account: string, month?: string) => f.taxPaid.filter((x) => x.account === account && (month === undefined || x.month === month)).reduce((sum, x) => sum + Number(x.amount_paise), 0);
    const gstTax = { owed: gstSum('client_bill'), claim: gstSum('vendor_bill'), paid: paidOf('gst_paid') };
    const gstNow = gstLeft(gstTax);
    const tdsSum = (type: TaxBill['entry_type']) => f.tds.filter((r) => r.entry_type === type).reduce((sum, r) => sum + Number(r.tds_paise), 0);
    const tdsNow = { kept: tdsSum('vendor_bill'), paid: paidOf('tds_paid'), cut: tdsSum('client_bill'), back: -paidOf('tds_claimed') };
    ws.addRow([]);
    ws.addRow(['GST and TDS']).font = { bold: true, size: 13 };
    head(ws, ['Record', 'Left to pay', 'Credit / to claim back']);
    let row = ws.addRow(['', rupees(gstNow.toPay), rupees(gstNow.credit)]);
    goTo(ws, 'GST record', sheetOf(key('gst', firm.id)));
    money(ws, row.number, [2], RED); money(ws, row.number, [3], GREEN);
    row = ws.addRow(['', rupees(Math.max(tdsNow.kept - tdsNow.paid, 0)), rupees(Math.max(tdsNow.cut - tdsNow.back, 0))]);
    goTo(ws, 'TDS record', sheetOf(key('tds', firm.id)));
    money(ws, row.number, [2], RED); money(ws, row.number, [3], GREEN);

    const partyOf = (r: TaxBill) => (r.counter_firm_id ? names.firms.get(r.counter_firm_id) : names.parties.get(r.party_id ?? '')) ?? '';
    {
      const gs = book.addWorksheet(sheetOf(key('gst', firm.id))!);
      back(gs, firm);
      title(gs, `GST record · ${firm.name}`, `Every bill with GST up to ${showDate(today)}. GST on our bills is owed to the government; GST on party bills we claim back.`);
      gs.addRow([]);
      for (const [label, value, color] of [
        ['GST on our bills (owed)', gstTax.owed, RED], ['GST on party bills (to claim back)', gstTax.claim, GREEN], ['GST paid', gstTax.paid, undefined],
        [gstNow.credit ? 'Credit left over' : 'GST left to pay', gstNow.credit || gstNow.toPay, gstNow.credit ? GREEN : RED],
      ] as [string, number, string | undefined][]) { const r = gs.addRow([label, rupees(value)]); r.font = { bold: true }; money(gs, r.number, [2], color); }
      gs.addRow([]);
      gs.addRow(['Month by month']).font = { bold: true, size: 13 };
      head(gs, ['Month', 'GST on our bills', 'GST on party bills', 'Paid for the month', 'To pay', 'Credit']);
      const months = [...new Set([...f.gst.map((r) => r.entry_date.slice(0, 7)), ...f.taxPaid.filter((x) => x.account === 'gst_paid' && x.month).map((x) => x.month!)])].sort();
      for (const m of months) {
        const inMonth = (type: TaxBill['entry_type']) => f.gst.filter((r) => r.entry_type === type && r.entry_date.startsWith(m)).reduce((sum, r) => sum + Number(r.gst_paise), 0);
        const tax = { owed: inMonth('client_bill'), claim: inMonth('vendor_bill'), paid: paidOf('gst_paid', m) };
        const left = gstLeft(tax);
        const r = gs.addRow([new Date(`${m}-01T00:00:00Z`), rupees(tax.owed), rupees(tax.claim), rupees(tax.paid), rupees(left.toPay), rupees(left.credit)]);
        r.getCell(1).numFmt = 'mmmm yyyy';
        money(gs, r.number, [2, 3, 4]); money(gs, r.number, [5], RED); money(gs, r.number, [6], GREEN);
      }
      gs.addRow([]);
      gs.addRow(['Every bill']).font = { bold: true, size: 13 };
      head(gs, ['Date', 'Entry no. / bill no.', 'Party or firm', 'Kind', 'Amount before GST', 'GST rate', 'GST', 'Bill total']);
      for (const r of f.gst) {
        const [base, tax] = [Number(r.base_paise), Number(r.gst_paise)];
        const x = gs.addRow([dateCell(r.entry_date), [r.serial, r.reference].filter(Boolean).join(' · '), partyOf(r), t(r.entry_type === 'vendor_bill' ? 'gst.input' : 'gst.output'),
          rupees(base), base ? `${Math.round((tax * 10_000) / base) / 100}%` : '', rupees(tax), rupees(base + tax)]);
        x.getCell(1).numFmt = 'd mmm yyyy';
        money(gs, x.number, [5, 8]); money(gs, x.number, [7], r.entry_type === 'vendor_bill' ? GREEN : RED);
      }
      if (f.gst.length === 0) gs.addRow(['No bills with GST']).font = { italic: true };
      widths(gs, [34, 30, 30, 22, 18, 10, 16, 16]);
    }
    {
      const ts = book.addWorksheet(sheetOf(key('tds', firm.id))!);
      back(ts, firm);
      title(ts, `TDS record · ${firm.name}`, `Every bill with TDS up to ${showDate(today)}. TDS we cut from parties is owed to the government; TDS clients cut from our bills we claim back.`);
      ts.addRow([]);
      for (const [label, value, color] of [
        ['TDS we cut from parties', tdsNow.kept, undefined], ['TDS paid to the government', tdsNow.paid, undefined], ['TDS left to pay', Math.max(tdsNow.kept - tdsNow.paid, 0), RED],
        ['TDS clients cut from our bills', tdsNow.cut, undefined], ['TDS got back', tdsNow.back, undefined], ['TDS to claim back', Math.max(tdsNow.cut - tdsNow.back, 0), GREEN],
      ] as [string, number, string | undefined][]) { const r = ts.addRow([label, rupees(value)]); r.font = { bold: true }; money(ts, r.number, [2], color); }
      ts.addRow([]);
      head(ts, ['Date', 'Entry no. / bill no.', 'Party or firm', 'Who cut it', 'Section', 'Rate', 'Amount before GST', 'TDS']);
      for (const r of f.tds) {
        const x = ts.addRow([dateCell(r.entry_date), [r.serial, r.reference].filter(Boolean).join(' · '), partyOf(r), t(r.entry_type === 'vendor_bill' ? 'tds.deducted' : 'tds.clientDeducted'),
          r.section, `${Number(r.rate_bp) / 100}%`, rupees(Number(r.base_paise)), rupees(Number(r.tds_paise))]);
        x.getCell(1).numFmt = 'd mmm yyyy';
        money(ts, x.number, [7, 8]);
      }
      if (f.tds.length === 0) ts.addRow(['No bills with TDS']).font = { italic: true };
      widths(ts, [34, 30, 30, 26, 10, 8, 18, 16]);
    }
    widths(ws, [42, 18, 16, 20, 16, 14, 14]);

    // A party's or client's statement, as on the Ledger page.
    const statement = (sheet: string, name: string, side: 'vendor' | 'client', lines: LedgerLine[]) => {
      const s = buildStatement(lines, '', '', { firstIsOpening: true });
      const ls = book.addWorksheet(sheet);
      back(ls, firm);
      title(ls, firm.name, `Statement of ${name} · all entries up to ${showDate(today)}`);
      const closing = roundOffSmall(s.closing);
      ls.addRow([]);
      // A debit balance is money we get: extra paid to a vendor, or what a client still owes.
      words(ls, closing === 0 ? t('ledger.settled')
        : t(`ledger.closing.${side}.${closing > 0 ? 'dr' : 'cr'}`, { firm: firm.name, name, amount: said(closing) }), closing === 0 ? null : closing > 0);
      ls.addRow([]);
      const top = head(ls, ['Date', 'Particulars', 'Bill / entry no.', t(`ledger.debit.${side}`), t(`ledger.credit.${side}`), 'Balance', 'Balance is']);
      ls.views = [{ state: 'frozen', ySplit: top }];
      // The first entry is the opening balance (owner decision 2026-12-10), as on the Ledger page.
      const openingRows = s.openingDate ? [{ date: s.openingDate, opening: true as const, balance: s.opening }] : [];
      for (const r of [...openingRows, ...s.lines]) {
        const bal = roundOffSmall(r.balance);
        if ('opening' in r) {
          const row = ls.addRow([dateCell(r.date), t('ledger.openingBalance'), '', null, null, rupees(bal),
            bal === 0 ? 'Nothing left' : t(`ledger.balanceWord.${side}.${bal > 0 ? 'dr' : 'cr'}`)]);
          row.font = { bold: true };
          money(ls, row.number, [6], bal === 0 ? undefined : bal > 0 ? GREEN : RED);
          continue;
        }
        const row = ls.addRow([
          dateCell(r.date),
          [t(`entryTypes.${r.entry_type}.title`), ...r.detail, r.narration].filter(Boolean).join(' · '),
          r.reference || r.serial,
          r.debit ? rupees(r.debit) : null, r.credit ? rupees(r.credit) : null,
          rupees(bal),
          bal === 0 ? 'Nothing left' : t(`ledger.balanceWord.${side}.${bal > 0 ? 'dr' : 'cr'}`),
        ]);
        money(ls, row.number, [4, 5]);
        money(ls, row.number, [6], bal === 0 ? undefined : bal > 0 ? GREEN : RED);
        row.getCell(7).font = { color: { argb: bal === 0 ? 'FF555555' : bal > 0 ? GREEN : RED } };
      }
      const n = totalRow(ls, ['', 'Total', '', rupees(s.debit), rupees(s.credit), rupees(closing)]);
      money(ls, n, [4, 5, 6]);
      dates(ls, 1);
      widths(ls, [13, 70, 20, 16, 16, 16, 18]);
      ls.getColumn(2).alignment = { wrapText: true, vertical: 'top' };
    };
    for (const p of f.parties) {
      const sheet = sheetOf(key('party', firm.id, p.id));
      if (sheet) statement(sheet, p.name, 'vendor', vendorLines(f.vendor.get(p.id)!, names));
    }
    for (const c of f.clients) {
      const sheet = sheetOf(key('client', firm.id, c.id));
      if (sheet) statement(sheet, c.name, 'client', clientLines(f.client.get(c.id)!, names, t));
    }

    // The account with each of our other firms.
    for (const o of f.others) {
      const sheet = sheetOf(key('pair', firm.id, o.id));
      if (!sheet) continue;
      const ps = book.addWorksheet(sheet);
      back(ps, firm);
      title(ps, `Account of ${firm.name} with ${o.name}`, `All entries up to ${showDate(today)}`);
      const owes = (due: number) => (due === 0 ? 'Settled' : due > 0 ? `${o.name} owes ${firm.name}` : `${firm.name} owes ${o.name}`);
      const rows = f.pairs.get(o.id)!;
      const now = Number(rows.at(-1)?.balance_paise ?? 0);
      ps.addRow([]);
      words(ps, now === 0 ? 'Settled' : `${owes(now)} ${said(now)}`, now === 0 ? null : now > 0);
      ps.addRow([]);
      const top = head(ps, ['Date', 'What happened', 'Entry no.', `Given to ${o.name}`, `Got from ${o.name}`, 'Balance', 'Balance is']);
      ps.views = [{ state: 'frozen', ySplit: top }];
      let given = 0, got = 0;
      for (const r of rows) {
        const amount = Number(r.amount_paise), bal = Number(r.balance_paise);
        const opening = r.entry_type === 'opening';
        if (!opening) { if (amount > 0) given += amount; else got -= amount; }
        const row = ps.addRow([
          dateCell(r.entry_date),
          [opening ? t('ledger.openingBalance') : r.entry_type === 'vendor_payment' ? t('between.paidParty') : t(`entryTypes.${r.entry_type}.title`),
            r.party_id && names.parties.get(r.party_id), r.site_id && names.sites.get(r.site_id), r.money_account_id && names.accounts.get(r.money_account_id),
            !opening && r.reference, !opening && r.narration].filter(Boolean).join(' · '),
          r.serial,
          !opening && amount > 0 ? rupees(amount) : null, !opening && amount < 0 ? rupees(amount) : null,
          rupees(bal), owes(bal),
        ]);
        money(ps, row.number, [4, 5]);
        money(ps, row.number, [6], bal === 0 ? undefined : bal > 0 ? GREEN : RED);
      }
      const n = totalRow(ps, ['', 'Total', '', rupees(given), rupees(got), rupees(now), owes(now)]);
      money(ps, n, [4, 5, 6]);
      dates(ps, 1);
      widths(ps, [13, 70, 18, 18, 18, 16, 34]);
      ps.getColumn(2).alignment = { wrapText: true, vertical: 'top' };
    }

    // Each bank and cash account's book.
    for (const a of f.accounts) {
      const bs = book.addWorksheet(sheetOf(key('account', a.id))!);
      back(bs, firm);
      title(bs, `${a.name} (${a.kind === 'bank' ? 'bank' : 'cash'}) · ${firm.name}`, `All entries up to ${showDate(today)} · balance now ${said(a.balance)}${a.balance < 0 ? ' overdrawn' : ''}`);
      bs.addRow([]);
      const top = head(bs, ['Date', 'Paid to / received from', 'What for', 'Entry no.', 'Money in', 'Money out', 'Balance', '']);
      bs.views = [{ state: 'frozen', ySplit: top }];
      let came = 0, went = 0;
      for (const r of f.money.get(a.id) ?? []) {
        const amount = Number(r.amount_paise), bal = Number(r.balance_paise);
        const opening = r.entry_type === 'opening';
        if (!opening) { if (amount > 0) came += amount; else went -= amount; }
        const row = bs.addRow([
          dateCell(r.entry_date),
          opening ? t('ledger.openingBalance') : lineName(r, names, t),
          opening ? '' : [r.reason && r.entry_type === 'other_in' && r.party_id ? t(`bankbook.reasons.${r.reason}`) : t(`entryTypes.${r.entry_type}.title`), r.reference, r.narration].filter(Boolean).join(' · '),
          r.serial,
          !opening && amount > 0 ? rupees(amount) : null, !opening && amount < 0 ? rupees(amount) : null,
          rupees(bal), bal < 0 ? 'overdrawn' : '',
        ]);
        if (bal < 0) row.getCell(8).font = { color: { argb: RED } };
        money(bs, row.number, [5], GREEN); money(bs, row.number, [6], RED); money(bs, row.number, [7], bal < 0 ? RED : undefined);
      }
      const n = totalRow(bs, ['', 'Total', '', '', rupees(came), rupees(went), rupees(a.balance), a.balance < 0 ? 'overdrawn' : '']);
      money(bs, n, [5, 6, 7]);
      dates(bs, 1);
      widths(bs, [13, 34, 60, 18, 16, 16, 16, 11]);
      bs.getColumn(3).alignment = { wrapText: true, vertical: 'top' };
    }
  }

  // ---- A person's or family's statement, worded as on their PDF ----
  const contentsLink = (ws: Worksheet, sheet: string, text: string) => { ws.addRow(['']); goTo(ws, `← Back to ${text}`, sheetOf(sheet)); ws.addRow([]); };
  const personSheet = (sheet: string, back: string, backText: string, name: string, s: PersonStatement, from: string, to: string, salary: boolean) => {
    const pdf = personPdf(s, { t, firm: labourFirmName && !salary ? labourFirmName : null, name, details: [], from, to, today, salary });
    const ws = book.addWorksheet(sheet);
    contentsLink(ws, back, backText);
    title(ws, name, `Ledger from ${showDate(from)} to ${showDate(to < today ? to : today)}`);
    ws.addRow([]);
    words(ws, pdf.words, s.closing === 0 ? null : s.closing < 0);
    ws.addRow([]);
    const top = head(ws, ['Date', 'Particulars', 'Details', t('pdf.earned'), t('pdf.taken'), 'Balance', 'Balance is']);
    ws.views = [{ state: 'frozen', ySplit: top }];
    const said = (paise: number) => (paise === 0 ? 'Nothing left' : paise > 0 ? 'To pay' : 'Extra paid');
    const opening = ws.addRow([dateCell(from), t('ledger.openingBalance'), '', null, null, rupees(s.opening), said(s.opening)]);
    money(ws, opening.number, [6]);
    s.lines.forEach((l, i) => {
      const row = ws.addRow([dateCell(l.date), pdf.rows[i]!.title, pdf.rows[i]!.detail ?? '', l.earned ? rupees(l.earned) : null, l.taken ? rupees(l.taken) : null, rupees(l.balance), said(l.balance)]);
      money(ws, row.number, [4, 5]);
      // Above zero is still to pay them (red); below, paid extra (green).
      money(ws, row.number, [6], l.balance === 0 ? undefined : l.balance > 0 ? RED : GREEN);
    });
    const n = totalRow(ws, ['', 'Total', '', rupees(s.earned), rupees(s.taken), rupees(s.closing), said(s.closing)]);
    money(ws, n, [4, 5, 6]);
    dates(ws, 1);
    widths(ws, [13, 34, 50, 16, 16, 16, 14]);
    ws.getColumn(3).alignment = { wrapText: true, vertical: 'top' };
  };

  // ---- Salary ----
  const sal = book.addWorksheet(sheetOf('salary')!);
  contentsLink(sal, 'Contents', 'Contents');
  title(sal, 'Salary', `What is left to pay each person on ${showDate(today)} (a fixed salary counts to the end of last month) · click a name to open their ledger`);
  for (const { tab, list } of people) {
    if (list.length === 0) continue;
    sal.addRow([]);
    sal.addRow([t(TAB_LABEL[tab])]).font = { bold: true, size: 13 };
    head(sal, ['Name', 'Earned', 'Paid, advanced or cut', 'Remaining to pay', 'Extra paid']);
    let left = 0, extra = 0;
    for (const { p, s } of list) {
      left += Math.max(s.closing, 0); extra += Math.max(-s.closing, 0);
      const row = sal.addRow(['', rupees(s.earned + Math.max(s.opening, 0)), rupees(s.taken + Math.max(-s.opening, 0)), rupees(Math.max(s.closing, 0)), rupees(Math.max(-s.closing, 0))]);
      goTo(sal, p.name, sheetOf(key('person', p.id)));
      money(sal, row.number, [2, 3]); money(sal, row.number, [4], RED); money(sal, row.number, [5], GREEN);
    }
    const n = totalRow(sal, ['Total', null, null, rupees(left), rupees(extra)]);
    money(sal, n, [4], RED); money(sal, n, [5], GREEN);
  }
  widths(sal, [40, 16, 22, 18, 16]);
  for (const { list } of people) {
    for (const { p, s } of list) personSheet(sheetOf(key('person', p.id))!, 'salary', 'Salary', p.name, s, p.person.from, p.person.to, true);
  }

  // ---- Labour payment ----
  if (gangs.length > 0) {
    const lab = book.addWorksheet(sheetOf('labour')!);
    contentsLink(lab, 'Contents', 'Contents');
    title(lab, 'Labour payment', `${labourFirmName ? `${labourFirmName} · ` : ''}what is left to pay each family on ${showDate(today)} · click a name to open its ledger`);
    lab.addRow([]);
    head(lab, ['Family', 'People', 'Earned', 'Paid, advanced or cut', 'Remaining to pay', 'Extra paid']);
    let left = 0, extra = 0;
    for (const g of gangs) {
      left += Math.max(g.s.closing, 0); extra += Math.max(-g.s.closing, 0);
      const row = lab.addRow(['', g.f.members.map((m) => m.name).join(', '), rupees(g.s.earned + Math.max(g.s.opening, 0)), rupees(g.s.taken + Math.max(-g.s.opening, 0)), rupees(Math.max(g.s.closing, 0)), rupees(Math.max(-g.s.closing, 0))]);
      goTo(lab, g.name, sheetOf(key('family', g.f.head.id)));
      money(lab, row.number, [3, 4]); money(lab, row.number, [5], RED); money(lab, row.number, [6], GREEN);
    }
    const n = totalRow(lab, ['Total', null, null, null, rupees(left), rupees(extra)]);
    money(lab, n, [5], RED); money(lab, n, [6], GREEN);
    widths(lab, [34, 40, 16, 22, 18, 16]);
    lab.getColumn(2).alignment = { wrapText: true, vertical: 'top' };
    for (const g of gangs) {
      const end = g.f.ledger.at(-1)!.month;
      personSheet(sheetOf(key('family', g.f.head.id))!, 'labour', 'Labour payment', g.name, g.s, `${g.f.ledger[0]!.month}-01`,
        new Date(Date.UTC(Number(end.slice(0, 4)), Number(end.slice(5, 7)), 0)).toISOString().slice(0, 10), false);
    }
  }

  // ---- Daily reports ----
  if (reportSites.length > 0) {
    const unitName = new Map((unitData ?? []).map((u) => [u.id as string, u.name as string]));
    const staffPay = new Map(staffDays.map((x) => [x.labour_day_id, Number(x.amount_paise)]));
    const staffIds = new Set(staffParties.map((p) => p.id));
    // A used line is valued at its own rate, else the average rate of what had arrived at the site by that day, as on the report.
    const averages = new Map<string, number | null>();
    const rateOn = (r: UseRow) => {
      if (r.rate_paise !== null) return Number(r.rate_paise);
      const k = `${r.site_id}|${r.material_id}|${r.use_date}`;
      if (!averages.has(k)) averages.set(k, stockLines(arrived.filter((b) => b.site_id === r.site_id && b.material_id === r.material_id), [], r.use_date)[0]?.rate ?? null);
      return averages.get(k)!;
    };
    const dayPayOf = (d: DayRow) => (staffPay.has(d.id) ? staffPay.get(d.id)! : Number(d.amount_paise ?? 0));
    const index = book.addWorksheet(sheetOf('reports')!);
    contentsLink(index, 'Contents', 'Contents');
    title(index, 'Daily reports', `Each site's days up to ${showDate(today)}: what the work done is worth and what the day cost · click a site to see every line`);
    const reportWidths = [14, 16, 16, 14, 14, 16, 16, 16];
    for (const site of reportSites) {
      const on = <R extends { site_id: string }>(rows: R[]) => rows.filter((r) => r.site_id === site.id);
      const [w, u, d, c, n] = [on(work), on(used), on(days), on(costs), on(notes)];
      const dates = [...new Set([...w.map((r) => r.work_date), ...u.map((r) => r.use_date), ...d.map((r) => r.work_date), ...c.map((r) => r.work_date), ...n.map((r) => r.work_date)])].sort();
      const totals = dates.map((date) => {
        const worth = w.filter((r) => r.work_date === date).reduce((sum, r) => sum + Number(r.amount_paise), 0);
        const mat = u.filter((r) => r.use_date === date).reduce((sum, r) => sum + valueOf(Number(r.quantity), rateOn(r)), 0);
        const present = d.filter((r) => r.work_date === date);
        const staff = present.filter((r) => staffIds.has(r.party_id)).reduce((sum, r) => sum + dayPayOf(r), 0);
        const labour = present.reduce((sum, r) => sum + dayPayOf(r), 0) - staff;
        const other = c.filter((r) => r.work_date === date).reduce((sum, r) => sum + Number(r.amount_paise), 0);
        return { date, worth, mat, labour, staff, other, cost: mat + labour + staff + other };
      });
      index.addRow([]);
      index.addRow(['']);
      goTo(index, site.name, sheetOf(key('report', site.id)));
      index.lastRow!.font = { bold: true, size: 13, color: { argb: BLUE }, underline: true };
      head(index, ['Date', 'Work done', 'Material used', 'Labour', 'Staff', 'Other costs', 'Total cost', 'Profit or loss']);
      const all = { worth: 0, mat: 0, labour: 0, staff: 0, other: 0, cost: 0 };
      for (const x of totals) {
        for (const k of Object.keys(all) as (keyof typeof all)[]) all[k] += x[k];
        const profit = x.worth - x.cost;
        const r = index.addRow([dateCell(x.date), rupees(x.worth), rupees(x.mat), rupees(x.labour), rupees(x.staff), rupees(x.other), rupees(x.cost), rupees(profit), profit < 0 ? 'loss' : '']);
        r.getCell(1).numFmt = 'd mmm yyyy';
        money(index, r.number, [2, 3, 4, 5, 6, 7]); money(index, r.number, [8], profit < 0 ? RED : GREEN);
      }
      const profit = all.worth - all.cost;
      const tr = totalRow(index, ['Total', rupees(all.worth), rupees(all.mat), rupees(all.labour), rupees(all.staff), rupees(all.other), rupees(all.cost), rupees(profit), profit < 0 ? 'loss' : '']);
      money(index, tr, [2, 3, 4, 5, 6, 7]); money(index, tr, [8], profit < 0 ? RED : GREEN);

      // The site's sheet: each day in full.
      const rs = book.addWorksheet(sheetOf(key('report', site.id))!);
      contentsLink(rs, 'reports', 'Daily reports');
      title(rs, `Daily reports · ${site.name}`, `Every day, every line, up to ${showDate(today)}`);
      const part = (label: string, columns: string[]) => { rs.addRow([label]).font = { bold: true, color: { argb: 'FF555555' } }; head(rs, columns); };
      for (const x of [...totals].reverse()) {
        const date = x.date;
        rs.addRow([]);
        const h = rs.addRow([dateCell(date)]);
        h.getCell(1).numFmt = 'dddd, d mmmm yyyy';
        h.font = { bold: true, size: 14 };
        const dw = w.filter((r) => r.work_date === date);
        if (dw.length) {
          part('Work done', ['Activity', 'Location', 'Quantity', 'Unit', 'Rate', 'Amount']);
          for (const r of dw) { const row = rs.addRow([r.activity, r.location ?? '', Number(r.quantity), r.unit_id ? unitName.get(r.unit_id) ?? '' : '', rupees(Number(r.rate_paise)), rupees(Number(r.amount_paise))]); money(rs, row.number, [5, 6]); }
        }
        const du = u.filter((r) => r.use_date === date);
        if (du.length) {
          part('Material used', ['Material', 'Work', 'Quantity', 'Unit', 'Rate', 'Amount']);
          for (const r of du) {
            const rate = rateOn(r);
            const row = rs.addRow([materialName(r.material_id), usedNote(r), Number(r.quantity), unitOf(r.material_id), rate === null ? null : rupees(Math.round(rate)), rupees(valueOf(Number(r.quantity), rate))]);
            money(rs, row.number, [5, 6]);
          }
        }
        const dd = d.filter((r) => r.work_date === date).sort((a, b) => Number(staffIds.has(b.party_id)) - Number(staffIds.has(a.party_id)) || (names.parties.get(a.party_id) ?? '').localeCompare(names.parties.get(b.party_id) ?? ''));
        if (dd.length) {
          part('Labour and staff', ['Name', 'Staff or worker', 'Present', 'OT hours', '', 'Day\'s pay']);
          for (const r of dd) {
            const row = rs.addRow([names.parties.get(r.party_id) ?? '', staffIds.has(r.party_id) ? 'Staff' : 'Worker', !r.present ? 'Absent' : r.half_day ? 'Half day' : 'Present', Number(r.ot_hours) || null, '', rupees(dayPayOf(r))]);
            money(rs, row.number, [6]);
          }
        }
        const dc = c.filter((r) => r.work_date === date);
        if (dc.length) {
          part('Other costs', ['What', 'Paid?', 'Quantity', '', 'Rate', 'Amount']);
          for (const r of dc) {
            const row = rs.addRow([r.description, r.entry_id ? 'Paid' : r.on_bill ? 'On a bill' : 'Not paid yet', r.quantity === null ? null : Number(r.quantity), '', r.rate_paise === null ? null : rupees(Number(r.rate_paise)), rupees(Number(r.amount_paise))]);
            money(rs, row.number, [5, 6]);
            if (!r.entry_id && !r.on_bill) row.getCell(2).font = { color: { argb: RED } };
          }
        }
        const note = n.find((r) => r.work_date === date)?.note;
        if (note) { rs.addRow(['Notes']).font = { bold: true, color: { argb: 'FF555555' } }; rs.addRow([note]).alignment = { wrapText: true }; }
        const profit = x.worth - x.cost;
        for (const [label, value, color] of [['Work done is worth', x.worth, undefined], ['The day cost', x.cost, undefined], [profit < 0 ? 'Loss for the day' : 'Profit for the day', profit, profit < 0 ? RED : GREEN]] as [string, number, string | undefined][]) {
          const row = rs.addRow([label, '', '', '', '', rupees(value)]);
          row.font = { bold: true };
          money(rs, row.number, [6], color);
        }
      }
      widths(rs, [40, 24, 12, 10, 14, 16]);
      rs.getColumn(1).alignment = { wrapText: true, vertical: 'top' };
    }
    widths(index, [...reportWidths, 8]);
  }

  // ---- Stock ----
  const st = book.addWorksheet(sheetOf('stock')!);
  contentsLink(st, 'Contents', 'Contents');
  title(st, 'Stock', `What arrived at each site, what was used (daily reports) and what is left, up to ${showDate(today)} · click a site to see each day`);
  const register = stockRegister(arrived, used, '0000-01-01', today);
  let all = 0;
  for (const site of stockSites) {
    const lines = register.filter((l) => l.site_id === site.id).sort((a, b) => materialName(a.material_id).localeCompare(materialName(b.material_id)));
    if (lines.length === 0) continue;
    st.addRow([]);
    st.addRow(['']);
    goTo(st, site.name, sheetOf(key('site', site.id)));
    st.lastRow!.font = { bold: true, size: 13, color: { argb: BLUE }, underline: true };
    head(st, ['Material', 'Unit', 'Arrived', 'Used', 'Left', 'Average rate', 'Value of what is left']);
    let siteValue = 0;
    for (const l of lines) {
      const value = valueOf(Math.max(l.closing, 0), l.rate);
      siteValue += value;
      const row = st.addRow([materialName(l.material_id), unitOf(l.material_id), l.arrived, l.used, l.closing, l.rate === null ? null : rupees(Math.round(l.rate)), rupees(value)]);
      if (l.closing < 0) { row.getCell(5).font = { color: { argb: RED } }; row.getCell(8).value = 'more used than arrived'; row.getCell(8).font = { color: { argb: RED } }; }
      money(st, row.number, [6, 7]);
    }
    all += siteValue;
    const n = totalRow(st, ['Total', '', null, null, null, null, rupees(siteValue)]);
    money(st, n, [7]);
  }
  st.addRow([]);
  const grand = totalRow(st, ['Value of stock at all sites', '', null, null, null, null, rupees(all)]);
  money(st, grand, [7]);
  widths(st, [34, 10, 12, 12, 12, 16, 20, 22]);

  for (const site of stockSites) {
    const ws = book.addWorksheet(sheetOf(key('site', site.id))!);
    contentsLink(ws, 'stock', 'Stock');
    title(ws, `Stock at ${site.name}`, `Every arrival and use, day by day, up to ${showDate(today)}`);
    const mine = <R extends { site_id: string; material_id: string }>(rows: R[], id: string) => rows.filter((r) => r.site_id === site.id && r.material_id === id);
    const ids = [...new Set([...arrived, ...used].filter((r) => r.site_id === site.id).map((r) => r.material_id))]
      .sort((a, b) => materialName(a).localeCompare(materialName(b)));
    for (const id of ids) {
      ws.addRow([]);
      ws.addRow([`${materialName(id)}${unitOf(id) ? ` (${unitOf(id)})` : ''}`]).font = { bold: true, size: 13 };
      head(ws, ['Date', 'What', 'Arrived', 'Used', 'Left after', 'Note']);
      const book2 = passbook(mine(arrived, id), mine(used, id), '0000-01-01', today);
      for (const l of book2.lines) {
        const isUse = 'use_date' in l.row;
        const row = ws.addRow([dateCell(l.date), isUse ? 'Used (daily report)' : 'Arrived', l.in || null, l.out || null, l.balance,
          isUse ? usedNote(l.row as UseRow) : (l.row as ArrivalRow).note]);
        if (l.balance < 0) row.getCell(5).font = { color: { argb: RED } };
      }
    }
    dates(ws, 1);
    widths(ws, [13, 22, 12, 12, 12, 44]);
  }

  // ---- Assets, as on the Assets page: valued at the average rate of the arrivals that had one ----
  if (sheetOf('assets')) {
    const as = book.addWorksheet(sheetOf('assets')!);
    contentsLink(as, 'Contents', 'Contents');
    title(as, 'Assets', `Company assets up to ${showDate(today)}: where they are now, every arrival and every move`);
    const cost = new Map<string, { qty: number; paise: number }>();
    for (const b of assetIn) {
      if (b.amount_paise === null) continue;
      const c = cost.get(b.material_id) ?? { qty: 0, paise: 0 };
      cost.set(b.material_id, { qty: c.qty + Number(b.quantity), paise: c.paise + Number(b.amount_paise) });
    }
    const worth = (id: string, n: number) => { const c = cost.get(id); return c && c.qty > 0 ? Math.round((c.paise / c.qty) * n) : 0; };
    const siteName = (id: string | null) => (id ? names.sites.get(id) ?? '' : '');
    const held = holdings(assetIn, assetMoves).filter((h) => h.now > 1e-9)
      .sort((a, b) => `${materialName(a.material_id)} ${siteName(a.site_id)}`.localeCompare(`${materialName(b.material_id)} ${siteName(b.site_id)}`));
    const total = held.reduce((sum, h) => sum + worth(h.material_id, h.now), 0);
    as.addRow([]);
    const v = as.addRow(['Worth of all assets', null, null, null, null, null, null, rupees(total)]);
    v.font = { bold: true, size: 12 };
    money(as, v.number, [8]);
    as.addRow([]);
    as.addRow(['Where they are now']).font = { bold: true, size: 13 };
    head(as, ['Asset', 'Site', 'Unit', 'Arrived here', 'Moved in', 'Moved out', 'At the site now', 'Worth']);
    for (const h of held) {
      const r = as.addRow([materialName(h.material_id), siteName(h.site_id), unitOf(h.material_id), h.bought || null, h.movedIn || null, h.movedOut || null, h.now, rupees(worth(h.material_id, h.now))]);
      money(as, r.number, [8]);
    }
    if (held.length === 0) as.addRow(['No assets at any site']).font = { italic: true };
    as.addRow([]);
    as.addRow(['Every arrival']).font = { bold: true, size: 13 };
    head(as, ['Date', 'Asset', 'Site', 'Quantity', 'Unit', 'Rate', 'Amount', 'Note']);
    for (const b of assetIn) {
      const r = as.addRow([dateCell(b.entry_date), materialName(b.material_id), siteName(b.site_id), Number(b.quantity), unitOf(b.material_id),
        b.rate_paise === null ? null : rupees(Number(b.rate_paise)), b.amount_paise === null ? null : rupees(Number(b.amount_paise)), b.note]);
      r.getCell(1).numFmt = 'd mmm yyyy';
      money(as, r.number, [6, 7]);
    }
    as.addRow([]);
    as.addRow(['Every move between sites']).font = { bold: true, size: 13 };
    head(as, ['Date', 'Asset', 'From', 'To', 'Quantity', 'Unit', '', 'Note']);
    for (const m of assetMoves) {
      const r = as.addRow([dateCell(m.move_date), materialName(m.material_id), siteName(m.from_site_id), siteName(m.to_site_id), Number(m.quantity), unitOf(m.material_id), '', m.note]);
      r.getCell(1).numFmt = 'd mmm yyyy';
    }
    if (assetMoves.length === 0) as.addRow(['No moves']).font = { italic: true };
    widths(as, [30, 24, 22, 14, 12, 14, 16, 36]);
  }

  return (await book.xlsx.writeBuffer()) as ArrayBuffer;
}
