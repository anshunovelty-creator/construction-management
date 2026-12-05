'use client';

import { useEffect } from 'react';
import { reportError } from '@/lib/report-error';

// A tab opened before the app was updated asks for code the new version no longer has.
const NEW_VERSION = /ChunkLoadError|Loading (CSS )?chunk|dynamically imported module|Importing a module script failed|Failed to find Server Action|older or newer deployment/i;
const RELOADED = 'crash-reloaded-at';

/**
 * What a page shows instead of a blank screen when it crashes. After an update it reloads by itself once (the saved
 * entry is safe; only the open page was old). Plain words, as the whole-app fallback has no translations.
 */
export function Crash({ error, reset }: { error: Error & { digest?: string }; reset?: () => void }) {
  const fresh = NEW_VERSION.test(`${error.name} ${error.message}`);
  // A crash in the browser (a server one carries a digest) is most often an old tab after an update, whatever words the
  // bundler uses, so it is reloaded too, once a minute at most; a lasting fault then shows this card.
  const reload = fresh || !error.digest;
  useEffect(() => {
    reportError(location.pathname + location.search, `${error.name}: ${error.message}`, error.digest).catch(() => {});
    const last = Number(sessionStorage.getItem(RELOADED) ?? 0);
    if (reload && Date.now() - last > 60_000) {
      sessionStorage.setItem(RELOADED, String(Date.now()));
      location.reload();
    }
  }, [error, reload]);

  return (
    <div className="card" role="alert" style={{ maxWidth: 560, margin: '48px auto', padding: 24 }}>
      <h1 style={{ marginTop: 0 }}>{fresh ? 'The app was updated' : 'This page could not be shown'}</h1>
      <p>Anything you saved before this is safe. Reload the page to carry on.</p>
      <p className="muted" style={{ wordBreak: 'break-word' }}>{error.message}{error.digest ? ` (${error.digest})` : ''}</p>
      <p style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="btn big" onClick={() => location.reload()}>Reload</button>
        {reset && <button type="button" className="btn big ghost" onClick={reset}>Try again</button>}
      </p>
    </div>
  );
}
