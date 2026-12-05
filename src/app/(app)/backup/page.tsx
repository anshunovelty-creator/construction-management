import { getTranslations } from 'next-intl/server';
import { Icon } from '@/components/icons';
import { requireProfile } from '@/lib/auth';

/** Admin → Backup: every table of the app in one Excel file, for the owner to keep. */
export default async function BackupPage() {
  await requireProfile('owner');
  const t = await getTranslations();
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
        <h2 className="card-title">{t('backup.technical')}</h2>
        <p className="hint">{t('backup.technicalHint')}</p>
        <a href="/backup/file" download className="btn ghost">{t('backup.technicalDownload')}</a>
      </div>
    </>
  );
}
