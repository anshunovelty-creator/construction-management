import { getTranslations } from 'next-intl/server';
import { buildBook } from '@/app/(app)/backup/book';
import { backupTables } from '@/app/(app)/backup/file/tables';
import { loadNames, todayInIndia } from '@/app/(app)/entries/data';
import { saveToDrive, type BackupFile } from '@/lib/backup/drive';
import { sendMail } from '@/lib/backup/mail';
import { signInAs } from '@/lib/backup/sign-in-as';

export const maxDuration = 60;

type Db = Parameters<typeof buildBook>[0];

/**
 * The automatic backup (owner decision 2026-12-05), run by Vercel Cron every night at about 23:00 India time: the ledger
 * book and the technical copy, both made as the owner (BACKUP_LOGIN_EMAIL) exactly as the Backup page makes them, go to
 * the owner's Google Drive every day and by email every Sunday to whoever the super-admin set on the Backup page (`?email=1` sends it on any day, for trying it). Anything
 * that fails is emailed as a warning, so a stopped backup is never silent. Open only with CRON_SECRET.
 */
export async function GET(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) return new Response('Not allowed', { status: 401 });

  const today = todayInIndia();
  const sunday = new Date(`${today}T00:00:00Z`).getUTCDay() === 0;
  const email = sunday || new URL(request.url).searchParams.get('email') === '1';
  const failed: string[] = [];
  const step = async (name: string, run: () => Promise<void>) => {
    try {
      await run();
    } catch (e) {
      failed.push(`${name}: ${(e as Error).message}`);
    }
  };

  let files: BackupFile[] = [];
  let mailTo: string[] = [];
  await step('Making the backup', async () => {
    const login = process.env.BACKUP_LOGIN_EMAIL;
    if (!login) throw new Error('BACKUP_LOGIN_EMAIL is not set');
    const db = (await signInAs(login)) as unknown as Db;
    const [t, names, settings] = await Promise.all([
      getTranslations(), loadNames(db), db.from('backup_settings').select('mail_to').maybeSingle(),
    ]);
    mailTo = settings.data?.mail_to ?? [];
    const [book, tables] = await Promise.all([buildBook(db, t, names), backupTables(db)]);
    files = [{ name: `Ledger book ${today}.xlsx`, data: book }, { name: `Technical backup ${today}.xlsx`, data: tables }];
  });
  if (files.length) {
    await step('Saving to Google Drive', () => saveToDrive(files));
    if (email) {
      await step('Sending the weekly email', () => sendMail(
        `Construction ledger backup ${today}`,
        `This week's backup is attached.\n\nLedger book: open this one to see every party, client, bank, salary, labour and stock ledger. If the app is ever down, work from it.\nTechnical backup: every table as stored, for rebuilding the app. Keep it, no need to open it.\n\nA copy of each day's backup is also in Google Drive, folder "Construction ledger backups".`,
        files,
        mailTo,
      ));
    }
  }

  if (!failed.length) return Response.json({ ok: true, date: today, emailed: email });
  console.error(`[backup failed] ${today}: ${failed.join(' | ')}`);
  await step('Sending the warning', () => sendMail(
    `Backup problem ${today}: please check`,
    `Tonight's automatic backup did not fully work:\n\n${failed.map((f) => `- ${f}`).join('\n')}\n\nYou can still take a backup by hand: Admin → Backup in the app.`,
  ));
  return Response.json({ ok: false, date: today, failed }, { status: 500 });
}
