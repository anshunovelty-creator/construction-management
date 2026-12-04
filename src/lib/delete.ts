/** Typed names are compared loosely: spaces at the ends and capitals do not matter. */
export const sameName = (typed: string, name: string) => typed.trim().toLowerCase() === name.trim().toLowerCase();

/** Setup lists where a delete asks for the record's name to be typed first. Firms are never deleted. */
export const TYPE_TO_DELETE = new Set(['sites', 'parties', 'workers', 'money-accounts']);

/** Entry types the super-admin can change (Stage 1, spec 2026-12-04); every other entry can only be deleted for now. */
export const CHANGEABLE = new Set(['vendor_bill', 'client_bill', 'vendor_payment', 'client_receipt']);
