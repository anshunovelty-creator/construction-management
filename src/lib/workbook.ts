/** One sheet of an Excel file: column names, then rows of plain values. */
export interface Sheet { name: string; columns: string[]; rows: unknown[][] }

/** Excel's sheet names: at most 31 characters, none of : \ / ? * [ ], and each one different. */
export function sheetNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((raw) => {
    const base = (raw.replace(/[:\\/?*[\]]/g, ' ').trim() || 'Sheet').slice(0, 31);
    let name = base;
    for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base.slice(0, 31 - String(i).length - 1)} ${i}`;
    used.add(name.toLowerCase());
    return name;
  });
}

/** A cell as Excel can hold it: numbers, text, true/false and dates as they are; anything else as its JSON. */
const cell = (v: unknown) => (v === null || v === undefined ? null : typeof v === 'object' ? JSON.stringify(v) : v);

/** The .xlsx file's bytes. ExcelJS is loaded only when a file is made, as it is large. */
export async function toWorkbook(sheets: Sheet[]): Promise<ArrayBuffer> {
  const { default: ExcelJS } = await import('exceljs');
  const book = new ExcelJS.Workbook();
  const names = sheetNames(sheets.map((s) => s.name));
  sheets.forEach((s, i) => {
    const ws = book.addWorksheet(names[i]!);
    if (s.columns.length > 0) {
      ws.addRow(s.columns).font = { bold: true };
      ws.views = [{ state: 'frozen', ySplit: 1 }];
    }
    for (const row of s.rows) ws.addRow(row.map(cell));
    // An empty table makes a sheet with no columns at all.
    ws.columns?.forEach((c, n) => { c.width = Math.min(60, Math.max(10, (s.columns[n]?.length ?? 0) + 2)); });
  });
  return (await book.xlsx.writeBuffer()) as ArrayBuffer;
}
