'use client';

import { useEffect, useState } from 'react';
import { classifyError, fromDigest, type ProblemKind } from '@/lib/errors';
import { reportError } from '@/lib/report-error';

// A tab opened before the app was updated asks for code the new version no longer has.
const NEW_VERSION = /ChunkLoadError|Loading (CSS )?chunk|dynamically imported module|Importing a module script failed|Failed to find Server Action|older or newer deployment/i;
const RELOADED = 'crash-reloaded-at';

const OURS = { title: 'This page could not be shown', body: 'Something went wrong on our side, not because of anything you did. Everything saved before is safe. Reload, or go to Home. If it keeps happening, tell us the code below.' };

/**
 * Why the page could not be shown, in plain words. Kept here, not in messages/en.json, as the whole-app fallback
 * (global-error) has no translations; the same kinds as `problems` in en.json (src/lib/errors.ts). A refusal on its
 * own (rule, duplicate, in use, too big) never crashes a page, so if one ever does it reads as our fault.
 */
const WHY: Record<ProblemKind | 'updated' | 'offline', { title: string; body: string }> = {
  updated: { title: 'The app was updated', body: 'This page was opened before the update. Reload to get the new version. Everything saved is safe.' },
  offline: { title: 'No internet', body: 'This phone or computer is not connected right now. Check mobile data or Wi-Fi; the page reloads by itself when the internet is back. Everything saved before is safe; anything being typed may need typing again.' },
  connection: { title: 'The server did not answer in time', body: 'The connection dropped or was too slow. Reload in a moment. Everything saved before is safe.' },
  signed_out: { title: 'You have been signed out', body: 'The login expired or was switched off. Sign in again to carry on.' },
  allowed: { title: 'Not open to your login', body: 'Your login cannot open this. Ask the owner if you need it.' },
  gone: { title: 'This is no longer there', body: 'It may have been deleted, perhaps from another phone. Go to Home and open it again from its list.' },
  ours: OURS, rule: OURS, duplicate: OURS, in_use: OURS, too_big: OURS,
};

/**
 * What a page shows instead of a blank screen when it crashes: why, in plain words, with Reload and Go to Home. After
 * an update it reloads by itself once (the saved entry is safe; only the open page was old); with no internet it waits
 * and reloads when the internet is back. Links are plain <a>, as the whole-app fallback has no router.
 */
export function Crash({ error, reset }: { error: Error & { digest?: string }; reset?: () => void }) {
  const [online, setOnline] = useState(true);
  const fresh = NEW_VERSION.test(`${error.name} ${error.message}`);
  const tagged = fromDigest(error.digest);
  const kind = fresh ? 'updated' : !online ? 'offline' : tagged?.kind ?? (error.digest ? 'ours' : classifyError(error).kind);
  // A crash in the browser (a server one carries a digest) is most often an old tab after an update, whatever words the
  // bundler uses, so it is reloaded too, once a minute at most; a lasting fault then shows this card.
  const reload = fresh || !error.digest;

  useEffect(() => {
    setOnline(navigator.onLine);
    const back = () => location.reload();
    const lost = () => setOnline(false);
    addEventListener('online', back);
    addEventListener('offline', lost);
    return () => { removeEventListener('online', back); removeEventListener('offline', lost); };
  }, []);

  useEffect(() => {
    reportError(location.pathname + location.search, `${error.name}: ${error.message}`, error.digest).catch(() => {});
    const last = Number(sessionStorage.getItem(RELOADED) ?? 0);
    if (reload && navigator.onLine && Date.now() - last > 60_000) {
      sessionStorage.setItem(RELOADED, String(Date.now()));
      location.reload();
    }
  }, [error, reload]);

  const why = WHY[kind];
  const code = tagged?.ref ?? error.digest;
  return (
    <div className="card" role="alert" style={{ maxWidth: 560, margin: '48px auto', padding: 24 }}>
      <h1 style={{ marginTop: 0 }}>{why.title}</h1>
      <p>{why.body}</p>
      {code && kind !== 'offline' && kind !== 'updated' && <p className="muted" style={{ wordBreak: 'break-word' }}>Code: {code}</p>}
      <p style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {kind === 'signed_out'
          ? <a className="btn big" href="/login">Sign in</a>
          : <button type="button" className="btn big" onClick={() => location.reload()}>Reload</button>}
        {/* Only a crash in the browser can be tried again in place; a server one would show the same error. */}
        {reset && !error.digest && kind !== 'signed_out' && <button type="button" className="btn big ghost" onClick={reset}>Try again</button>}
        <a className="btn big ghost" href="/overview">Go to Home</a>
      </p>
    </div>
  );
}
