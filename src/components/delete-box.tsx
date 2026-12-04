'use client';

import { useState, type ReactNode } from 'react';
import { sameName } from '@/lib/delete';
import { SubmitButton } from '@/components/submit-button';

/**
 * "Delete" at the foot of a change page. Closed until tapped. An important record (`typeLabel` given) must have its
 * name typed before the button works, so nothing is deleted by a slip of the hand; the server checks the name again.
 */
export function DeleteBox({ action, name, title, warning, typeLabel, reasonLabel, confirmLabel, error, left, open }: {
  action: (data: FormData) => Promise<void>;
  name: string;
  title: string;
  warning: string;
  /** "Type {name} to delete it". Left out: one tap deletes. */
  typeLabel?: string;
  /** Asks why, in a box named `reason` that must be filled (an entry's delete). */
  reasonLabel?: string;
  confirmLabel: string;
  error?: string;
  /** What still keeps it from being deleted, shown under the warning. */
  left?: ReactNode;
  /** Starts open (inside a pop-up that was opened to delete). */
  open?: boolean;
}) {
  const [typed, setTyped] = useState('');
  return (
    <details className="cancel card delete-box" open={open || Boolean(error)}>
      <summary>{title}</summary>
      <p className="hint">{warning}</p>
      {left}
      {error && <p className="error form-error" role="alert">{error}</p>}
      <form action={action} className="delete-form">
        {reasonLabel && (
          <label>
            <span>{reasonLabel}</span>
            <input name="reason" required autoComplete="off" />
          </label>
        )}
        {typeLabel && (
          <label>
            <span>{typeLabel}</span>
            <input name="confirm" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={name} />
          </label>
        )}
        <SubmitButton className="btn danger" disabled={Boolean(typeLabel) && !sameName(typed, name)}>{confirmLabel}</SubmitButton>
      </form>
    </details>
  );
}
