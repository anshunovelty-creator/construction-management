'use client';

import { useTranslations } from 'next-intl';
import { usePathname } from 'next/navigation';

/** Which kind of page it was, from the link, so the card can say the likely reason. */
const REASONS: [RegExp, 'between' | 'bankbook' | 'entries' | 'party' | 'people' | 'machines'][] = [
  [/^\/between\//, 'between'],
  [/^\/bankbook\//, 'bankbook'],
  [/^\/entries\//, 'entries'],
  [/^\/(party|client|borrowed|ledger)\b/, 'party'],
  [/^\/(salary|labour)\//, 'people'],
  [/^\/machines\//, 'machines'],
];

/**
 * Any page or record that is not there, said in plain words with the likely reason, and a way home. Inside the app
 * it keeps the menu and the firm switch; `src/app/not-found.tsx` shows the same card for a link that matches no page.
 * Plain <a> links, as a missing page should load fresh.
 */
export default function NotFound() {
  const t = useTranslations('problems.notFound');
  const path = usePathname() ?? '';
  const reason = REASONS.find(([re]) => re.test(path))?.[1] ?? 'other';
  return (
    <div className="card" role="alert" style={{ maxWidth: 560, margin: '48px auto', padding: 24 }}>
      <h1 style={{ marginTop: 0 }}>{t('title')}</h1>
      <p>{t(reason)}</p>
      <p style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <a className="btn big" href="/overview">{t('home')}</a>
        <button type="button" className="btn big ghost" onClick={() => history.back()}>{t('back')}</button>
      </p>
    </div>
  );
}
