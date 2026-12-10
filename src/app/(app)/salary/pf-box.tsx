'use client';

import { useState, useTransition } from 'react';
import { asRupees } from '@/components/form';
import { rupeesToPaise } from '@/lib/money';
import { setPf } from './actions';

/**
 * The PF to cut from one person each month, typed in rupees (owner decision 2026-12-09, replacing the on/off switch),
 * from `month` on until typed again. Saved in place when the box is left or Enter is pressed, and only when changed;
 * it has no name, so a form around it (the Skill sheet) neither sends it nor is sent by its Enter. A wrong amount goes
 * back to what was saved, and so does one the server refuses.
 */
export function PfBox({ id, month, paise, label }: { id: string; month: string; paise: number; label: string }) {
  const shown = paise ? asRupees(paise) : '';
  const [value, setValue] = useState(shown);
  const [pending, start] = useTransition();
  const save = () => {
    let amount: number;
    try { amount = value.trim() === '' ? 0 : rupeesToPaise(value); } catch { setValue(shown); return; }
    if (amount === paise) return;
    // Not saved: back to what was saved, so the box never shows a PF that is not being cut.
    start(async () => { if (!(await setPf(id, month, amount).catch(() => false))) setValue(shown); });
  };
  return (
    <input className="pf-box" aria-label={label} title={label} aria-busy={pending} value={value} placeholder="–"
      inputMode="decimal" pattern="[₹,\s\d]*(\.\d{1,2})?" onChange={(e) => setValue(e.target.value)} onBlur={save}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }} />
  );
}
