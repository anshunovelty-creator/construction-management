'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cancelEntry, entryPreview, type EntryPreview } from '@/app/(app)/entries/actions';
import { DeleteBox } from '@/components/delete-box';
import { ListLink as Link } from '@/components/list-link';
import { showPaise } from '@/lib/money';

/**
 * A row's ⋯ on the ledger, a bankbook and the Day book (super-admin, owner decision 2026-12-04): Open, Change, and
 * Delete in a pop-up that first shows what will go. Deleting comes back to the list it was opened from.
 */
export function EntryMenu({ id, serial, changeable }: { id: string; serial: string; changeable: boolean }) {
  const t = useTranslations('entries');
  const menu = useRef<HTMLDetailsElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [preview, setPreview] = useState<EntryPreview | null | undefined>(undefined);
  const [back, setBack] = useState('');
  // The pop-up lives in the page body while open, not inside the row's table.
  const [deleting, setDeleting] = useState(false);
  useEffect(() => { if (deleting) dialog.current?.showModal(); }, [deleting]);

  const openDelete = () => {
    if (menu.current) menu.current.open = false;
    setBack(location.pathname + location.search);
    setPreview(undefined);
    setDeleting(true);
    entryPreview(id).then(setPreview, () => setPreview(null));
  };

  return (
    <>
      <details ref={menu} className="more row-menu no-print" onToggle={(e) => {
        // Opens to whichever side has room: rows near the screen's foot or left edge would push it off the screen.
        const box = e.currentTarget.querySelector<HTMLElement>('.more-menu');
        if (!box || !e.currentTarget.open) return;
        box.style.cssText = '';
        const r = box.getBoundingClientRect();
        if (r.left < 8) box.style.cssText += 'left:0;right:auto;';
        if (r.bottom > innerHeight - 8) box.style.cssText += 'top:auto;bottom:calc(100% + 8px);';
      }}>
        <summary className="btn ghost small" aria-label={t('menu.label', { serial })}>⋯</summary>
        <div className="more-menu card">
          <Link href={`/entries/${id}`}>{t('menu.open')}</Link>
          {changeable && <Link href={`/entries/${id}/change`}>{t('menu.change')}</Link>}
          <button type="button" className="minus" onClick={openDelete}>{t('menu.delete')}</button>
        </div>
      </details>
      {deleting && createPortal(
      <dialog ref={dialog} className="card quick-dialog rcv" aria-label={t('deleteTitle')} onClose={() => setDeleting(false)}
        onClick={(e) => e.target === dialog.current && dialog.current.close()}>
        <div className="quick-card-head">
          <h2>{t('delete', { serial })}</h2>
          <button type="button" className="btn ghost small" onClick={() => dialog.current?.close()}>{t('menu.close')}</button>
        </div>
        {preview === undefined && <p className="muted">{t('menu.loading')}</p>}
        {preview && (
          <>
            <p><b>{preview.title}</b> · {preview.date} · {preview.firms}</p>
            <p className="hint">{t('menu.goes')}</p>
            <div className="table-wrap">
              <table>
                <tbody>
                  {preview.lines.map((l, i) => (
                    <tr key={i}>
                      <td>{l.label}</td>
                      <td className={`num ${l.amount > 0 ? 'up' : 'down'}`}>{l.amount > 0 ? '+' : '−'}{showPaise(Math.abs(l.amount))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {preview.live ? (
              <DeleteBox open action={cancelEntry.bind(null, id, back)} name={preview.serial}
                title={t('deleteTitle')}
                warning={t('deleteWarning', { serial: preview.serial, firms: preview.firms })}
                reasonLabel={t('reason')}
                typeLabel={t('deleteType', { serial: preview.serial })}
                confirmLabel={t('delete', { serial: preview.serial })}
                left={preview.ticked ? <p className="hint">{t('tickedNote')}</p> : undefined} />
            ) : <p className="muted">{t('status.cancelled')}</p>}
          </>
        )}
      </dialog>,
      document.body)}
    </>
  );
}
