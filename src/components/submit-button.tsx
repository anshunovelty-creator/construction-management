'use client';

import { useFormStatus } from 'react-dom';

/**
 * A form's save button that answers the moment it is tapped: while the form is saving it is switched off (no second
 * save from a double tap) and shows a small spinner beside its label. Works inside any `<form action={…}>`,
 * including forms in server components.
 */
export function SubmitButton({ disabled, children, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const { pending } = useFormStatus();
  return (
    <button {...rest} type="submit" disabled={disabled || pending} aria-busy={pending || undefined}>
      {children}
    </button>
  );
}
