import { getTranslations } from 'next-intl/server';
import { SubmitButton } from '@/components/submit-button';
import type { createClient } from '@/lib/supabase/server';
import { setFirmLink } from './actions';
import { loadFirms, loadLinks, mayBill } from './data';

/** Setup → Firms: every way one of our firms could bill another, each switched on or off by the owner. */
export async function FirmLinks({ db, problem }: { db: Awaited<ReturnType<typeof createClient>>; problem?: string }) {
  const [t, firms, links] = await Promise.all([getTranslations(), loadFirms(db), loadLinks(db)]);
  if (firms.length < 2) return null;
  const ways = firms.flatMap((s) => firms.filter((k) => k.id !== s.id).map((k) => ({ supplier: s, taker: k, on: mayBill(links, s.id, k.id) })));
  return (
    <section className="our-firms">
      <h2 className="card-title">{t('between.links.title')}</h2>
      <p className="hint">{t('between.links.hint')}</p>
      {(problem === 'owes' || problem === 'error') && <p className="banner bad" role="alert"><span>{t(`between.links.${problem}`)}</span></p>}
      <div className="table-wrap">
        <table>
          <tbody>
            {ways.map(({ supplier, taker, on }) => (
              <tr key={`${supplier.id}/${taker.id}`}>
                <td>{t('between.links.bills', { supplier: supplier.name, taker: taker.name })}</td>
                <td className={on ? 'plus strong' : 'muted'}>{t(on ? 'between.links.on' : 'between.links.off')}</td>
                <td className="num">
                  <form action={setFirmLink.bind(null, supplier.id, taker.id, !on)}>
                    <SubmitButton className="btn ghost small">{t(on ? 'between.links.switchOff' : 'between.links.switchOn')}</SubmitButton>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
