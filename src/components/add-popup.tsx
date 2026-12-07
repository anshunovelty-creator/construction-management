'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import type { Field } from '@/lib/masters/registry';
import { Form, type Choices, type FormAction } from './form';
import { Icon, type IconName } from './icons';
import { useUnsaved } from './unsaved';

/**
 * "+ Add" on a page: a new party, client, lender, bank, staff member or worker in a pop-up, so nobody has to go to Setup
 * (owner decision 2026-12-07). It closes once saved and the page behind already lists the new name.
 */
export function AddPopup({ label, title, icon, fields, choices, defaults, hintPrefix, action }: {
  label: string;
  title: string;
  icon?: IconName;
  fields: Field[];
  choices: Choices;
  defaults?: Record<string, string>;
  hintPrefix: string;
  action: FormAction;
}) {
  const t = useTranslations('quick');
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  useUnsaved(() => open && typed);
  useEffect(() => {
    const box = dialog.current;
    const done = (e: Event) => {
      setSaved((e as CustomEvent<string>).detail);
      box?.close();
    };
    box?.addEventListener('entry-saved', done);
    return () => box?.removeEventListener('entry-saved', done);
  }, []);
  const show = () => {
    setSaved(null);
    setTyped(false);
    setOpen(true);
    dialog.current?.showModal();
  };
  return (
    <>
      <button type="button" className="btn big ghost" aria-haspopup="dialog" onClick={show}>
        {icon ? <Icon name={icon} /> : '＋'} {label}
      </button>
      {saved && <p role="status" className="quick-saved">{t('added', { name: saved })}</p>}
      {/* Esc closes it too; a click on the dimmed page around it closes it. */}
      <dialog ref={dialog} className="card quick-dialog" aria-label={title} onInput={() => setTyped(true)}
        onClose={() => setOpen(false)} onClick={(e) => e.target === dialog.current && dialog.current.close()}>
        {open && (
          <>
            <div className="quick-card-head">
              <h2>{title}</h2>
              <button type="button" className="btn ghost small" onClick={() => dialog.current?.close()}>{t('close')}</button>
            </div>
            <Form fields={fields} choices={choices} defaults={defaults} hintPrefix={hintPrefix} action={action} submitLabel={label} />
          </>
        )}
      </dialog>
    </>
  );
}
