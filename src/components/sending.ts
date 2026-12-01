'use client';

import { useState, useTransition, type FormEvent } from 'react';

/**
 * Saving without waiting (2026-12-01): on Save the form keeps a copy of what was typed, clears at once so the next lines
 * can be typed, and saves in the background. When the answer comes it drops the copy, or, if the save was refused,
 * hands it to `restore` so nothing typed is lost and the error's line numbers still point at the right lines.
 * One save at a time. Use `sending` to show what is on its way and to keep the leave-without-saving question.
 */
export function useSending<T>({ typed, clear, restore, answer, save }: {
  /** What the form holds now. */
  typed: T;
  /** Empty the form for the next lines. */
  clear: () => void;
  /** Put back what was sent (after anything typed since, as the form decides). */
  restore: (sent: T) => void;
  /** The action's latest answer (useActionState's state): a new object each time a save comes back. */
  answer: { error?: string };
  /** useActionState's dispatch. */
  save: (data: FormData) => void;
}) {
  const [sending, setSending] = useState<T | null>(null);
  const [seen, setSeen] = useState(answer);
  const [, start] = useTransition();
  if (answer !== seen) {
    setSeen(answer);
    if (sending !== null) {
      if (answer.error) restore(sending);
      setSending(null);
    }
  }
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (sending !== null) return;
    const data = new FormData(e.currentTarget);
    setSending(typed);
    clear();
    start(() => save(data));
  };
  return { sending, submit };
}
