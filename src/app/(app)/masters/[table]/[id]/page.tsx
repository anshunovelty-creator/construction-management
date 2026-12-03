import { ListLink as Link } from '@/components/list-link';
import { notFound, redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Form } from '@/components/form';
import { requireProfile } from '@/lib/auth';
import { toFormValue } from '@/lib/masters/parse';
import { getMaster, mayEdit } from '@/lib/masters/registry';
import { DeleteBox } from '@/components/delete-box';
import { createClient } from '@/lib/supabase/server';
import { TYPE_TO_DELETE } from '@/lib/delete';
import { deleteMaster, saveMaster } from '../../actions';
import { loadChoices } from '../../options';
import { Icon } from '@/components/icons';

export default async function MasterEditPage({
  params,
  searchParams,
}: {
  params: Promise<{ table: string; id: string }>;
  searchParams: Promise<{ error?: string; used?: string }>;
}) {
  const { table: slug, id } = await params;
  const { error, used } = await searchParams;
  const profile = await requireProfile();
  const def = getMaster(slug, profile.role);
  if (!def) notFound();
  if (!mayEdit(def, profile.role)) redirect(`/masters/${slug}`);
  const db = await createClient();
  const { data: row } = await db.from(def.table).select('*').eq('id', id).maybeSingle();
  if (!row) notFound();
  const [choices, t] = await Promise.all([loadChoices(db, def.fields), getTranslations()]);
  const defaults = Object.fromEntries(def.fields.map((f) => [f.name, toFormValue(f, row[f.name])]));
  const name = String(row.name ?? row.ref ?? row.code);
  // A person: what still keeps them from being deleted (their PF switches and opening balance go into the bin with them).
  const person = profile.role === 'owner' && (slug === 'workers' || slug === 'parties');
  const count = async (table: string) => (await db.from(table).select('*', { count: 'exact', head: true }).eq('party_id', id)).count ?? 0;
  const [months = 0, money = 0, days = 0, entries = 0, lines = 0] = person
    ? await Promise.all(['salary_months', 'salary_money', 'labour_day', 'entries', 'entry_lines'].map(count)) : [];
  const left = [
    months > 0 && <li key="months">{t('masters.delete.left.months', { count: months })} <Link href={`/salary/${id}`} className="underline">{t('masters.delete.left.open')}</Link></li>,
    money > 0 && <li key="money">{t('masters.delete.left.money', { count: money })} <Link href={`/salary/${id}#money`} className="underline">{t('masters.delete.left.open')}</Link></li>,
    days > 0 && <li key="days">{t('masters.delete.left.days', { count: days })}</li>,
    (entries > 0 || lines > 0) && <li key="entries">{t('masters.delete.left.entries')}</li>,
  ].filter(Boolean);
  const usedBy = used && t.has(`masters.delete.usedBy.${used}`) ? t(`masters.delete.usedBy.${used}`) : used;

  return (
    <>
      <p className="mb-2">
        <Link href={`/masters/${slug}`} className="back">
          <Icon name="chevronLeft" size={16} /> {t(`masters.${slug}`)}
        </Link>
      </p>
      <h2 className="card-title">
        {t('masters.edit')}: {name}
      </h2>
      <Form fields={def.fields} defaults={defaults} choices={choices} hintPrefix="masterForm.hints" action={saveMaster.bind(null, slug, id)} submitLabel={t('masters.save')} />

      {slug === 'money-accounts' && row.firm_id && profile.role === 'owner' && (
        <p className="mt-6"><Link href={`/bankbook/${id}/opening`} className="btn ghost"><Icon name="bank" /> {t('bankbook.buttons.opening')}</Link></p>
      )}

      {/* A firm is never deleted: every entry, site and account hangs off it. It can only be renamed. */}
      {/* A PF rate is changed, not deleted: months already paid were worked out with it. */}
      {profile.role === 'owner' && slug !== 'pf-rates' && (slug === 'firms' ? <p className="hint mt-6">{t('masters.delete.noFirm')}</p> : (
        <DeleteBox action={deleteMaster.bind(null, slug, id)} name={name}
          title={t('masters.delete.title')} warning={t('masters.delete.warning')}
          typeLabel={TYPE_TO_DELETE.has(slug) ? t('masters.delete.typeName', { name }) : undefined}
          confirmLabel={t('masters.delete.confirm', { name })}
          left={left.length > 0 && <div className="banner bad"><div><p>{t('masters.delete.left.title')}</p><ul className="left-list">{left}</ul></div></div>}
          error={!error ? undefined : error === 'in_use' ? t('masters.delete.inUse', { what: usedBy ?? '' })
            : error === 'name' ? t('masters.delete.wrongName') : t(`errors.${error === 'not_allowed' ? 'not_allowed' : 'save_failed'}`)} />
      ))}
    </>
  );
}
