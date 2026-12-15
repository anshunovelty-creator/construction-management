import type { getTranslations } from 'next-intl/server';
import type { PersonStatement } from '@/lib/ledger/person-statement';
import { showPaise } from '@/lib/money';
import { showDate } from '@/app/(app)/entries/data';
import type { LedgerPdfData } from '../ledger-share';

type T = Awaited<ReturnType<typeof getTranslations>>;
const amount = (paise: number) => (paise ? showPaise(paise) : '');

/**
 * A worker's, staff member's or labour family's statement worded for the PDF. Above zero is what is still to pay them
 * (red), below zero what they were paid extra (green, with a minus), as on their pages. No firm (the Labour login reads
 * none): no firm line, and the closing words say it without one. `salary`: the slip's words for paid and PF.
 */
export function personPdf(s: PersonStatement, o: { t: T; firm: string | null; name: string; details: string[]; from: string; to: string; today: string; salary?: boolean }): LedgerPdfData & { words: string } {
  const { t } = o;
  const tone = (paise: number) => (paise > 0 ? 'minus' as const : paise < 0 ? 'plus' as const : undefined);
  const words = s.closing === 0 ? t('ledger.settled')
    : t(`pdf.${s.closing > 0 ? 'closingToPay' : 'closingExtra'}${o.firm ? '' : 'NoFirm'}`, { firm: o.firm ?? '', name: o.name, amount: showPaise(Math.abs(s.closing)) });
  return {
    firm: o.firm ?? '',
    title: t('pdf.ledgerOf', { name: o.name }),
    details: o.details,
    period: t('ledger.period', { from: showDate(o.from), to: showDate(o.to) }),
    printedOn: t('ledger.printedOn', { date: showDate(o.today) }),
    summary: [
      { label: t('ledger.openingBalance'), value: showPaise(s.opening) },
      { label: t('pdf.earned'), value: showPaise(s.earned) },
      { label: t('pdf.taken'), value: showPaise(s.taken) },
      { label: t(s.closing < 0 ? 'pdf.extraPaid' : 'pdf.toPay'), value: showPaise(s.closing), tone: tone(s.closing) },
    ],
    words,
    wordsTone: tone(s.closing),
    head: { date: t('ledger.date'), particulars: t('ledger.particulars'), debit: t('pdf.taken'), credit: t('pdf.earned'), balance: t('ledger.balance') },
    opening: { date: showDate(o.from), title: t('ledger.openingBalance'), debit: '', credit: '', balance: showPaise(s.opening) },
    rows: s.lines.map((l) => ({
      date: showDate(l.date),
      title: l.kind === 'salary' && l.to ? t('pdf.lines.salaryFor', { from: showDate(l.date), to: showDate(l.to) })
        : l.kind === 'pf' ? (l.pfRate === undefined ? t(o.salary ? 'salary.pfLessTyped' : 'salary.pf') : t(o.salary ? 'salary.pfLess' : 'pdf.lines.pf', { rate: l.pfRate / 100 }))
          : l.kind === 'payment' && o.salary ? t('salary.kindPaid')
            : t(`pdf.lines.${l.kind}`),
      detail: [
        l.who,
        (l.days || l.otHours) && t('pdf.lines.worked', { days: l.days ?? 0, ot: l.otHours ?? 0 }),
        l.dayPay && t('pdf.lines.perDay', { amount: showPaise(l.dayPay) }),
        l.method && t(`labour.methods.${l.method}`),
        l.note,
      ].filter(Boolean).join(' · ') || undefined,
      debit: amount(l.taken),
      credit: amount(l.earned),
      balance: showPaise(l.balance),
    })),
    empty: t('ledger.none'),
    closing: { date: showDate(o.to), title: t('ledger.closingBalance'), debit: showPaise(s.taken), credit: showPaise(s.earned), balance: showPaise(s.closing) },
    pageLabel: t('pdf.page', { page: '{page}', pages: '{pages}' }),
  };
}
