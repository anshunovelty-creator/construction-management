'use client';

import { useTranslations } from 'next-intl';
import { useActionState, useEffect, useOptimistic } from 'react';
import { switchFirm, type SwitchState } from '@/app/(app)/firm/actions';
import { Icon } from '@/components/icons';
import type { Firm } from '@/lib/firm';

/** Distinct colours for the firms in the list, in order (red is left out: it means money to pay). */
const HUES = [230, 152, 25, 330, 190, 45, 280, 205];

/** A firm's initials on its own colour (fixed by its place in the list), so the working firm can be told apart at a glance. */
function FirmBadge({ name, hue }: { name: string; hue: number }) {
  const words = name.replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean);
  const initials = (words.length > 1 ? words[0]![0]! + words[1]![0]! : (words[0] ?? '?').slice(0, 2)).toUpperCase();
  return <span className="firm-badge" aria-hidden="true" style={{ '--firm-h': hue } as React.CSSProperties}>{initials}</span>;
}

/**
 * The working firm at the top right. With more than one firm, tapping it lists them; tapping one switches at once on
 * screen (the new name shows and the page dims while the new firm's figures load), and goes back if the switch fails.
 */
export function FirmSwitch({ firms, firm }: { firms: Firm[]; firm: Firm }) {
  const t = useTranslations('firm');
  const [shown, show] = useOptimistic(firm);
  const [state, action, pending] = useActionState(async (prev: SwitchState, data: FormData) => {
    const to = firms.find((f) => f.id === data.get('firm'));
    if (to) show(to);
    // The page being left, so the switch can land on the new firm's matching page.
    data.set('path', location.pathname + location.search);
    return switchFirm(prev, data);
  }, {});
  // The page under the switch dims until the new firm's figures are in.
  useEffect(() => {
    document.documentElement.toggleAttribute('data-switching', pending);
    return () => document.documentElement.removeAttribute('data-switching');
  }, [pending]);

  const hue = (id: string) => HUES[Math.max(0, firms.findIndex((f) => f.id === id)) % HUES.length]!;
  const pill = <>
    <FirmBadge name={shown.name} hue={hue(shown.id)} />
    <span className="firm-names"><small>{t('workingIn')}</small><b>{shown.name}</b></span>
  </>;
  if (firms.length < 2) return <span className="firm-switch firm-pill">{pill}</span>;
  return (
    // A new key per firm closes the menu the moment one is picked.
    <details key={shown.id} className="more firm-switch">
      <summary className="firm-pill" aria-label={t('switchLabel', { firm: shown.name })} aria-busy={pending}>
        {pill}<Icon name="chevron" size={14} />
      </summary>
      <form action={action} className="more-menu card">
        <p className="menu-label">{t('menuTitle')}</p>
        {firms.map((f) =>
          f.id === shown.id ? (
            // Already working here: tapping it just closes the menu, with no trip to the server.
            <button key={f.id} type="button" className="nav-link" aria-current="true"
              onClick={(e) => e.currentTarget.closest('details')?.removeAttribute('open')}>
              <FirmBadge name={f.name} hue={hue(f.id)} /><span>{f.name}</span>
            </button>
          ) : (
            <button key={f.id} type="submit" name="firm" value={f.id} className="nav-link" disabled={pending}>
              <FirmBadge name={f.name} hue={hue(f.id)} /><span>{f.name}</span>
            </button>
          ),
        )}
      </form>
      {state.failed && !pending && <p role="alert" className="error firm-failed">{t('switchFailed')}</p>}
    </details>
  );
}
