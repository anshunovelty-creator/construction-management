/**
 * A phone number as WhatsApp knows it: digits only, with the country code (India's 91 added to a
 * 10-digit number, or in place of a leading 0). Anything that cannot be a number gives null, so no link is shown.
 */
export function waNumber(phone: string | null | undefined): string | null {
  const d = (phone ?? '').replace(/\D/g, '');
  if (d.length === 10 && /^[6-9]/.test(d)) return `91${d}`;
  if (d.length === 11 && d.startsWith('0')) return waNumber(d.slice(1));
  if (d.length === 12 && d.startsWith('91')) return waNumber(d.slice(2));
  if (d.length === 13 && d.startsWith('091')) return waNumber(d.slice(3));
  return null;
}

