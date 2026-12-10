import { loadFailed } from '@/lib/errors';
import { createClient as createReader } from '@supabase/supabase-js';
import { unstable_cache } from 'next/cache';
import type { Names } from '@/lib/ledger/plain';
import { env } from '@/lib/supabase/env';
import type { createClient } from '@/lib/supabase/server';

type Db = Awaited<ReturnType<typeof createClient>>;

type NameRows = { firms: Row[]; parties: Row[]; sites: Row[]; accounts: Row[]; people: { user_id: string; full_name: string }[] };
type Row = { id: string; name: string };
type Reader = Pick<Db, 'from'>;

/** Cleared (updateTag) by every save that adds, renames, deletes or restores a firm, party, site, account or person. */
export const NAMES_TAG = 'names';

async function readNames(db: Reader): Promise<NameRows> {
  const [firms, parties, sites, accounts, people] = await Promise.all([
    db.from('firms').select('id, name'),
    db.from('parties').select('id, name'),
    db.from('sites').select('id, name'),
    db.from('money_accounts').select('id, name'),
    db.from('profiles').select('user_id, full_name'),
  ]);
  for (const r of [firms, parties, sites, accounts, people]) if (r.error) loadFailed(r.error);
  return { firms: firms.data ?? [], parties: parties.data ?? [], sites: sites.data ?? [], accounts: accounts.data ?? [], people: people.data ?? [] } as NameRows;
}

/**
 * Names of everything an entry can mention, as the signed-in user may see them. Kept per person for up to five
 * minutes (2026-12-01), as they change rarely and many pages show them; every save that changes one clears it
 * (NAMES_TAG). Read with the person's own sign-in, so their read rules apply; never shared between people.
 */
export async function loadNames(db: Db): Promise<Names & { people: Map<string, string> }> {
  const [{ data: claims }, { data: session }] = await Promise.all([db.auth.getClaims(), db.auth.getSession()]);
  const userId = claims?.claims.sub;
  const token = session.session?.access_token;
  const rows = userId && token
    ? await unstable_cache(
      // Cookies cannot be read inside a cached function, so it gets its own client with this person's token.
      () => readNames(createReader(env('NEXT_PUBLIC_SUPABASE_URL'), env('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'), {
        global: { headers: { Authorization: `Bearer ${token}` } },
        auth: { persistSession: false, autoRefreshToken: false },
      })),
      ['names', userId],
      { tags: [NAMES_TAG], revalidate: 300 },
    )()
    : await readNames(db);
  const map = (list: Row[]) => new Map(list.map((r) => [r.id, r.name]));
  return {
    firms: map(rows.firms),
    parties: map(rows.parties),
    sites: map(rows.sites),
    accounts: map(rows.accounts),
    people: new Map(rows.people.map((p) => [p.user_id, p.full_name])),
  };
}

const DAY = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** "2026-10-17" -> "17 Oct 2026". */
export const showDate = (ymd: string) => DAY.format(new Date(`${ymd}T00:00:00Z`));

const MOMENT = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata',
});

/** A saved time, in India: "31 Oct 2026, 11:42 am". */
export const showMoment = (iso: string) => MOMENT.format(new Date(iso));

/** Today in India, as YYYY-MM-DD. */
export const todayInIndia = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
