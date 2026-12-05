import nodemailer from 'nodemailer';
import type { BackupFile } from './drive';

/**
 * Mail from the Gmail account in BACKUP_MAIL_FROM (with an app password, not its real one) to `to`: the addresses the
 * super-admin set on the Backup page, or BACKUP_MAIL_TO (commas) when none are set.
 */
export async function sendMail(subject: string, text: string, files: BackupFile[] = [], to: string[] = []): Promise<void> {
  const from = process.env.BACKUP_MAIL_FROM;
  const pass = process.env.BACKUP_MAIL_PASSWORD;
  const list = to.length ? to : (process.env.BACKUP_MAIL_TO ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!from || !pass || !list.length) throw new Error('BACKUP_MAIL_FROM, BACKUP_MAIL_PASSWORD and someone to send to must be set');
  const mailer = nodemailer.createTransport({ service: 'gmail', auth: { user: from, pass } });
  await mailer.sendMail({
    from, to: list, subject, text,
    attachments: files.map((f) => ({ filename: f.name, content: Buffer.from(f.data) })),
  });
}
