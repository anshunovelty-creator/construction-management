'use client';

import { useTranslations } from 'next-intl';
import type { FormState } from '@/components/form';

/**
 * The last part of an entry's Change form (super-admin, owner decision 2026-12-04): why it is changed, and its number
 * typed, as Delete asks. Inside the form, so both go with the save; `changeEntry` checks them again. Refilled from what
 * was typed when the save comes back with an error.
 */
export function ChangeConfirm({ serial, values }: { serial: string; values?: FormState['values'] }) {
  const t = useTranslations();
  const typed = (name: string) => {
    const v = values?.[name];
    return (Array.isArray(v) ? v[0] : v) ?? '';
  };
  return (
    <fieldset className="card change-confirm">
      <legend className="bill-section">{t('entries.change.confirmTitle')}</legend>
      <div className="field">
        <label htmlFor="change-reason">{t('entries.change.reason')}</label>
        <input id="change-reason" name="change_reason" required autoComplete="off" defaultValue={typed('change_reason')} />
      </div>
      <div className="field">
        <label htmlFor="change-confirm">{t('entries.change.type', { serial })}</label>
        <input id="change-confirm" name="confirm" required autoComplete="off" placeholder={serial} defaultValue={typed('confirm')} />
      </div>
    </fieldset>
  );
}
