import type { getTranslations } from 'next-intl/server';
import type { PdfCell, TablePdfData } from '@/components/ledger-share';
import { showPaise } from '@/lib/money';
import { QTY } from '@/lib/stock';
import { lineSerial } from '@/lib/work';
import type { SheetData } from './print-sheet';

/** The daily report as its shared PDF: the printed sheet (print-sheet.tsx), section by section, from the same figures. */
export function reportPdf(d: SheetData, all: Awaited<ReturnType<typeof getTranslations>>): TablePdfData {
  const t = (key: string, values?: Record<string, string | number>) => all(`report.${key}`, values);
  const count = (mark: 'P' | 'H' | 'A') => d.labour.filter((l) => l.mark === mark).length;
  const qty = (n: number, unit = '') => `${QTY.format(n)} ${unit}`.trim();
  const col = (key: string, width: number, num = false) => ({ label: t(key), width, num });
  const no = col('no', 1);
  const tone = d.totals.profit < 0 ? 'minus' as const : 'plus' as const;
  const total = (label: string, paise: number): PdfCell[] => ['', { text: label, span: 4 }, showPaise(paise)];
  let materialNo = 0;
  return {
    firm: d.firm ?? '',
    title: t('sheet.title'),
    details: [`${t('site')}: ${d.site}`, `${t('sheet.preparedBy')}: ${d.preparedBy}`],
    period: `${t('date')}: ${d.date}`,
    printedOn: t('sheet.printedOn', { when: d.printedOn }),
    summary: [
      { label: t('workTotal'), value: showPaise(d.totals.work) },
      { label: t('costTotal'), value: showPaise(d.totals.cost) },
      { label: t('profit'), value: showPaise(d.totals.profit), tone },
      { label: t('labourHeading'), value: t('labour.marked', { p: count('P'), h: count('H'), a: count('A') }) },
    ],
    sections: [
      {
        title: `1. ${t('workHeading')}`,
        head: [no, col('activity', 4.5), col('measurement', 3), col('quantity', 2.3, true), col('rate', 2, true), col('amount', 2.2, true)],
        rows: d.work.flatMap((a) => [
          ...a.rows.map((r, i) => ({ cells: [
            lineSerial(a.no, i, a.rows.length), i === 0 ? { text: a.name, sub: a.location ?? undefined, bold: true } : '', r.measurement,
            qty(r.quantity, r.unit), showPaise(r.rate), showPaise(r.amount),
          ] })),
          ...(a.rows.length > 1 ? [{ look: 'group' as const, cells: total(t('activityTotal', { name: a.name }), a.total) }] : []),
        ]),
        foot: [total(t('workTotal'), d.totals.work)],
        empty: t('sheet.nil'),
      },
      {
        title: `2. ${t('materialHeading')}`,
        head: [no, col('material', 3.5), col('used', 2.2, true), col('rate', 2, true), col('amount', 2.2, true), col('left', 2.2, true), col('remark', 2.5)],
        rows: d.material.flatMap((g) => [
          ...(g.name || d.material.length > 1 ? [{ look: 'group' as const, cells: ['', { text: g.name || t('otherMaterials'), span: 3 }, showPaise(g.total), { text: '', span: 2 }] }] : []),
          ...g.rows.map((r) => ({ cells: [
            String(++materialNo), { text: r.name, bold: true }, qty(r.quantity, r.unit), r.rate === null ? '–' : showPaise(Math.round(r.rate)), showPaise(r.amount), r.left, r.remark,
          ] })),
        ]),
        foot: [['', { text: t('sheet.total'), span: 3 }, showPaise(d.totals.material), { text: '', span: 2 }]],
        empty: t('sheet.nil'),
      },
      {
        title: `3. ${t('labourHeading')}`,
        head: [no, col('labour.name', 5), col('labour.attendance', 2.2), col('labour.ot', 1.8, true), col('labour.dayPay', 2.2, true), col('amount', 2.2, true)],
        rows: d.labour.map((r, i) => ({ look: r.present ? undefined : 'faint' as const, cells: [
          String(i + 1), { text: r.staff ? `${r.name} (${t('labour.staff')})` : r.name, bold: true }, t(`labour.mark.${r.mark}`),
          r.ot > 0 ? t('labour.otHours', { n: r.ot }) : '–', r.present ? showPaise(r.dayPay) : '–', showPaise(r.amount),
        ] })),
        foot: [total(t('labourTotal'), d.totals.labour), total(t('staffTotal'), d.totals.staff)],
        empty: t('sheet.nil'),
      },
      {
        title: `4. ${t('otherHeading')}`,
        head: [no, col('other.description', 4.5), col('other.head', 3), col('other.quantity', 1.8, true), col('rate', 2.2, true), col('amount', 2.2, true)],
        rows: d.other.map((r, i) => ({ cells: [String(i + 1), { text: r.description, bold: true }, r.head, qty(r.quantity), showPaise(r.rate), showPaise(r.amount)] })),
        foot: [total(t('sheet.total'), d.totals.other)],
        empty: t('sheet.nil'),
      },
      { title: `5. ${t('noteHeading')}`, text: d.note || t('sheet.nil') },
      {
        title: `6. ${t('profitHeading')}`,
        head: [{ label: '', width: 3 }, col('amount', 1, true)],
        rows: [
          { cells: [{ text: t('workTotal'), bold: true }, { text: showPaise(d.totals.work), bold: true }] },
          ...([['materialHeading', d.totals.material], ['labourTotal', d.totals.labour], ['staffTotal', d.totals.staff], ['otherHeading', d.totals.other]] as const)
            .map(([what, paise]) => ({ cells: [t('less', { what: t(what) }), showPaise(paise)] })),
        ],
        foot: [[{ text: t('profit'), tone }, { text: showPaise(d.totals.profit), tone }]],
        empty: '',
      },
    ],
    signs: [{ name: d.preparedBy, role: t('sheet.supervisorSign') }, { role: t('sheet.checkedSign') }],
    pageLabel: all('pdf.page', { page: '{page}', pages: '{pages}' }),
  };
}
