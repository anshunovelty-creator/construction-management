import { createClient } from '@supabase/supabase-js';
import { createAdminClient } from '@/lib/supabase/admin';
import { env } from '@/lib/supabase/env';

/**
 * Supabase signed in as the login with this email, for a job no one is signed in to (the nightly backup): the admin key
 * makes a one-time sign-in link (no email is sent) and it is used at once, so every read rule and owner check applies
 * exactly as when that person downloads the backup themselves. Server only.
 */
export async function signInAs(email: string) {
  const { data, error } = await createAdminClient().auth.admin.generateLink({ type: 'magiclink', email });
  if (error) throw new Error(`Could not sign in as the backup login: ${error.message}`);
  const db = createClient(env('NEXT_PUBLIC_SUPABASE_URL'), env('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const signed = await db.auth.verifyOtp({ token_hash: data.properties.hashed_token, type: 'magiclink' });
  if (signed.error || !signed.data.session) throw new Error(`Could not sign in as the backup login: ${signed.error?.message ?? 'no session'}`);
  return db;
}
