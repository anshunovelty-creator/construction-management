import { ListLink as Link } from '@/components/list-link';
import { getTranslations } from 'next-intl/server';
import { requireProfile } from '@/lib/auth';
import { saveMachine } from '../actions';
import { MachineForm } from '../machine-form';
import { Icon } from '@/components/icons';

export default async function NewMachinePage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await requireProfile('owner', 'office');
  const t = await getTranslations();
  const { error } = await searchParams;
  return (
    <>
      <Link href="/machines" className="back"><Icon name="chevronLeft" size={16} /> {t('machines.title')}</Link>
      <h1>{t('machines.add')}</h1>
      {error && <p className="banner bad">{t.has(`machines.errors.${error}`) ? t(`machines.errors.${error}`) : error}</p>}
      <MachineForm action={saveMachine.bind(null, null)} t={t} />
    </>
  );
}
