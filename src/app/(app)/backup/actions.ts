'use server';

import { redirect } from 'next/navigation';
import { requireSuperadmin } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

/** Who gets the weekly backup email, typed one per line or with commas (super-admin only; the database checks again). */
export async function saveBackupMail(form: FormData): Promise<void> {
  await requireSuperadmin();
  const list = [...new Set(String(form.get('mail_to') ?? '').split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean))];
  if (list.some((m) => !EMAIL.test(m))) redirect('/backup?mail=bad');
  const db = await createClient();
  const { error } = await db.from('backup_settings').upsert({ id: true, mail_to: list, updated_at: new Date().toISOString() });
  redirect(error ? '/backup?mail=error' : '/backup?mail=saved');
}
