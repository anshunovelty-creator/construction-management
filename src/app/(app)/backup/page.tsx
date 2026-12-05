import { getTranslations } from 'next-intl/server';
import { Icon } from '@/components/icons';
import { SubmitButton } from '@/components/submit-button';
import { requireProfile } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { saveBackupMail } from './actions';

/** Admin → Backup: the ledger book, the technical copy, and who gets the automatic weekly backup email. */
export default async function BackupPage({ searchParams }: { searchParams: Promise<{ mail?: string }> }) {
  const profile = await requireProfile('owner');
  const db = await createClient();
  const [t, { mail }, { data }] = await Promise.all([
    getTranslations(), searchParams, db.from('backup_settings').select('mail_to').maybeSingle(),
  ]);
  const mailTo: string[] = data?.mail_to ?? [];
  return (
    <>
      <h1>{t('backup.title')}</h1>
      <p className="lede">{t('backup.lede')}</p>
      <div className="card labour-form">
        {/* A file, not a page: a plain link the browser downloads. */}
        <a href="/backup/book" download className="btn big"><Icon name="download" /> {t('backup.download')}</a>
        <p className="hint">{t('backup.bookHint')}</p>
        <p className="hint">{t('backup.pages')}</p>
      </div>
      <div className="card labour-form">
        <h2 className="card-title">{t('backup.auto.title')}</h2>
        <p className="hint">{t('backup.auto.hint')}</p>
        {mail === 'saved' && <p className="banner" role="status">{t('backup.auto.saved')}</p>}
        {mail === 'bad' && <p role="alert" className="error">{t('backup.auto.bad')}</p>}
        {mail === 'error' && <p role="alert" className="error">{t('backup.auto.error')}</p>}
        {profile.is_superadmin ? (
          <form action={saveBackupMail}>
            <label>
              {t('backup.auto.mailTo')}
              <textarea name="mail_to" rows={3} defaultValue={mailTo.join('\n')} placeholder={t('backup.auto.placeholder')} />
            </label>
            <SubmitButton className="btn">{t('backup.auto.save')}</SubmitButton>
          </form>
        ) : (
          <p>{t('backup.auto.mailTo')}: {mailTo.length ? mailTo.join(', ') : t('backup.auto.nobody')}</p>
        )}
      </div>
      <div className="card labour-form">
        <h2 className="card-title">{t('backup.technical')}</h2>
        <p className="hint">{t('backup.technicalHint')}</p>
        <a href="/backup/file" download className="btn ghost">{t('backup.technicalDownload')}</a>
      </div>
    </>
  );
}
