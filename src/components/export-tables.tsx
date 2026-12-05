'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Icon } from '@/components/icons';
import { toWorkbook, type Sheet } from '@/lib/workbook';

// ₹ amounts become numbers, so Excel can add them up; anything else stays as written.
const MONEY = /^([-−])?\s?₹?\s?(\d[\d,]*(\.\d+)?)$/;
const value = (text: string): string | number => {
  const m = MONEY.exec(text);
  return m && (text.includes('₹') || /^\d[\d,]*(\.\d+)?$/.test(text)) ? Number(m[2]!.replace(/,/g, '')) * (m[1] ? -1 : 1) : text;
};
const words = (el: Element) => (el as HTMLElement).innerText.replace(/\s+/g, ' ').trim();

/** Every table on the page as sheets, read as shown (never changed); columns with no heading, such as buttons, are left out. */
export function readTables(root: ParentNode): Sheet[] {
  return [...root.querySelectorAll('table')].map((table, i) => {
    const head = [...(table.tHead?.rows[table.tHead.rows.length - 1]?.cells ?? [])];
    const keep = head.map((c) => words(c) !== '');
    const rows = [...table.querySelectorAll(':scope > tbody > tr, :scope > tfoot > tr')].map((tr) => {
      const cells: (string | number)[] = [];
      for (const td of (tr as HTMLTableRowElement).cells) {
        cells.push(value(words(td)));
        for (let n = 1; n < td.colSpan; n++) cells.push('');
      }
      return head.length ? cells.filter((_, n) => keep[n] ?? true) : cells;
    });
    const caption = table.caption ? words(table.caption) : '';
    return { name: caption || `Table ${i + 1}`, columns: head.filter((_, n) => keep[n]).map(words), rows };
  }).filter((s) => s.rows.length > 0);
}

/** Top strip: download the tables of the page being looked at as one Excel file, named after the page. */
export function ExportTables() {
  const t = useTranslations('backup');
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    const main = document.querySelector('main') ?? document.body;
    const sheets = readTables(main);
    if (sheets.length === 0) {
      setNote(t('noTable'));
      setTimeout(() => setNote(null), 2500);
      return;
    }
    setBusy(true);
    try {
      const title = (main.querySelector('h1') as HTMLElement | null)?.innerText.trim() || document.title;
      const file = await toWorkbook(sheets.length === 1 ? [{ ...sheets[0]!, name: title }] : sheets);
      const url = URL.createObjectURL(new Blob([file], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `${title.replace(/[\\/:*?"<>|]/g, ' ').trim()} ${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="export-tables no-print">
      <button type="button" className="btn ghost small" onClick={run} disabled={busy} aria-busy={busy} title={t('exportTitle')}>
        <Icon name="download" /> <span>{t('export')}</span>
      </button>
      {note && <span role="status" className="hint">{note}</span>}
    </span>
  );
}
