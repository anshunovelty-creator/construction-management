import { ListLink as Link } from '@/components/list-link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { SubmitButton } from '@/components/submit-button';
import { requireProfile } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { leaveFamily } from '../../../actions';
import { CollapsiblePageHeader } from '@/components/collapsible-page-header';

/** A family's people: add a member, change or delete one, or take a member out of the family. */
export default async function MembersPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  await requireProfile('owner', 'office', 'labour');
  const t = await getTranslations();
  const [{ id }, { error }] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { data: people } = await (await createClient()).from('labour_workers')
    .select('id, name, skill, is_active').eq('head_id', id).order('name');
  const head = people?.find((p) => p.id === id);
  if (!head) notFound();
  const members = [head, ...people!.filter((p) => p.id !== id)];

  return (
    <>
      <CollapsiblePageHeader back={{ href: `/labour/family/${id}`, label: head.name }} title={t('labour.manageMembersOf', { name: head.name })}
        bar={<Link href={`/labour/new?head=${id}`} className="btn">{t('labour.addMemberShort')}</Link>}>
        <p className="lede">{t('labour.membersLede')}</p>
        {error && <p className="banner bad">{t.has(`labour.errors.${error}`) ? t(`labour.errors.${error}`) : error}</p>}
      </CollapsiblePageHeader>
      <div className="card table-wrap flush">
        <table className="ledger">
          <thead>
            <tr>
              <th>{t('labour.name')}</th>
              <th>{t('labour.skill')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.id}>
                <td>{m.name}{m.id === id && <span className="ledger-note">{t('labour.head')}</span>}{!m.is_active && <span className="ledger-note">{t('labour.notActive')}</span>}</td>
                <td>{m.skill}</td>
                <td>
                  <div className="day-picker">
                    <Link href={`/labour/${m.id}/edit`} className="btn ghost small">{t('labour.changeOrDelete')}</Link>
                    {m.id !== id && (
                      <form action={leaveFamily.bind(null, id, m.id)}>
                        <SubmitButton className="btn ghost small">{t('labour.leaveFamily')}</SubmitButton>
                      </form>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
