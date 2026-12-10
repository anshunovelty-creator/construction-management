import { ListLink as Link } from '@/components/list-link';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { ListLink } from '@/components/list-link';
import { sameName } from '@/lib/delete';
import type { createClient } from '@/lib/supabase/server';
import { BalanceCell } from '../party/shared';
import { linked, loadDues, loadFirms, loadLinks, mayBill } from './data';

/**
 * Our other firms on the Parties and Clients pages (owner decision 2026-12-05): under Parties a firm that bills us (Setup →
 * Firms) or that we owe; under Clients one we bill or that owes us, so the rows match what the pages add to Remaining to
 * pay / to receive (`firmsDue`). A firm opens its page, laid out like a party's or a client's.
 */
type OurFirmsProps = { db: Awaited<ReturnType<typeof createClient>>; firm: { id: string; name: string }; side: 'party' | 'client' };

/** The page does not wait for this list (2026-12-10): it starts loading after the page's own data, one more trip. */
export function OurFirms(props: OurFirmsProps) {
  return <Suspense fallback={null}><OurFirmsList {...props} /></Suspense>;
}

async function OurFirmsList({ db, firm, side }: OurFirmsProps) {
  const [t, firms, dues, links, { data: kept }] = await Promise.all([
    getTranslations(), loadFirms(db), loadDues(db), loadLinks(db),
    db.from('parties').select('id, name').in('kind', ['vendor', 'client']).eq('is_active', true),
  ]);
  const dueOf = (id: string) => dues.get(`${firm.id}/${id}`) ?? 0;
  const others = firms.filter((f) => f.id !== firm.id && linked(links, firm.id, f.id)
    && (side === 'party' ? mayBill(links, f.id, firm.id) || dueOf(f.id) < 0 : mayBill(links, firm.id, f.id) || dueOf(f.id) > 0));
  if (others.length === 0) return null;
  // A firm kept as a party too would be counted outside the account between firms.
  const twice = (kept ?? []).filter((p) => firms.some((f) => sameName(f.name, p.name)));
  return (
    <section className="our-firms">
      {twice.map((p) => (
        <p key={p.id} className="banner bad">
          <span>{t('between.twice', { name: p.name })} <Link href={`/masters/parties/${p.id}`} className="underline">{t('between.openParty')}</Link></span>
        </p>
      ))}
      <div className="card table-wrap flush">
        <table className="ledger clickable">
          <thead><tr><th>{t('between.ourFirms')}</th><th className="num">{t(side === 'party' ? 'party.balance' : 'client.balance')}</th></tr></thead>
          <tbody>
            {others.map((o) => (
              <tr key={o.id}>
                <td><ListLink href={`/between/${o.id}`} className="party-link">{o.name}</ListLink> <span className="pill common small-pill">{t('between.ourFirm')}</span></td>
                {/* A party's balance is above zero when we owe it; a client's when it owes us. */}
                <BalanceCell paise={side === 'party' ? -dueOf(o.id) : dueOf(o.id)} t={t} side={side} />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
