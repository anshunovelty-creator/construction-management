import type { getTranslations } from 'next-intl/server';
import type { Names } from '@/lib/ledger/plain';
import { showPaise } from '@/lib/money';

type T = Awaited<ReturnType<typeof getTranslations>>;

/** One line of a party's, client's or site's ledger, ready for `buildStatement`. */
export interface LedgerLine {
  entry_id: string;
  serial: string;
  entry_type: string;
  date: string;
  status: string;
  reference: string;
  /** Where the money went or came from, already named: a site, an account, a party, items. */
  detail: string[];
  narration: string;
  debit: number;
  credit: number;
  common?: boolean;
}

/** Columns every ledger view shares. */
interface ViewRow {
  entry_id: string; serial: string; entry_type: string; entry_date: string; status: string; reference: string; narration: string;
}
export type VendorRow = ViewRow & { party_id?: string; amount_paise: string | number; site_id: string | null; money_account_id: string | null; item_names: string | null };
export type ClientRow = ViewRow & {
  party_id?: string; receivable_paise: string | number; gross_paise: string | number; gst_paise: string | number; site_id: string | null; money_account_id: string | null;
};
export type SiteRow = ViewRow & { cost_paise: string | number; billed_paise: string | number; firm_id: string | null; party_id: string | null; item_names: string | null };

export const base = (r: ViewRow) => ({
  entry_id: r.entry_id, serial: r.serial, entry_type: r.entry_type, date: r.entry_date, status: r.status, reference: r.reference, narration: r.narration,
});
export const named = (...bits: (string | null | undefined)[]) => bits.filter((b): b is string => !!b);

/** A vendor's ledger lines (view `party_rows`, in date order), as the Ledger page and the backup book show them. */
export const vendorLines = (rows: VendorRow[], names: Names): LedgerLine[] => rows.map((r) => {
  const amount = Number(r.amount_paise);
  const paid = r.entry_type === 'vendor_payment';
  return {
    ...base(r),
    detail: named(r.site_id && names.sites.get(r.site_id), r.money_account_id && names.accounts.get(r.money_account_id), r.item_names),
    // From our books: a bill is owed to the vendor (credit), a payment clears it (debit).
    debit: paid ? amount : 0,
    credit: paid ? 0 : amount,
  };
});

/** A client's ledger lines (view `client_rows`, in date order). */
export const clientLines = (rows: ClientRow[], names: Names, t: T): LedgerLine[] => rows.map((r) => {
  const due = Number(r.receivable_paise);
  // client_rows' gross includes GST.
  const gst = Number(r.gst_paise);
  const gross = Number(r.gross_paise) - gst;
  return {
    ...base(r),
    detail: named(
      r.site_id && names.sites.get(r.site_id),
      r.money_account_id && names.accounts.get(r.money_account_id),
      r.entry_type === 'client_bill'
        ? [
          t('ledger.bill.gross', { amount: showPaise(gross) }),
          gst > 0 && t('ledger.bill.gst', { amount: showPaise(gst) }),
          gross + gst > due && t('ledger.bill.cut', { amount: showPaise(gross + gst - due) }),
        ].filter(Boolean).join(' ')
        : null,
    ),
    // A bill (net of what the client cut) is owed to us (debit); money received clears it (credit).
    debit: Math.max(due, 0),
    credit: Math.max(-due, 0),
  };
});
