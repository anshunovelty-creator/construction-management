import { createServerClient } from '@supabase/ssr';
import { createClient as createReader } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { env } from './env';
import { SIGNING_KEYS } from './keys';

/**
 * Longest wait for one request. Supabase stops a signed-in user's query after 8 s anyway, so nothing real takes longer;
 * the gateway itself waits a minute on a server that is down, which would leave a blank page that long.
 */
const WAIT_MS = 15_000;

/**
 * Every request waits at most WAIT_MS, so a server that is down shows "did not answer" in seconds, not minutes. Reads
 * (GET, HEAD) are tried up to three times when the connection drops or Supabase is briefly unavailable (502–504), so a
 * passing blip does not become an error page; one that ran out of time is not tried again. Saves (POST, PATCH, DELETE,
 * and every rpc) are never repeated, as the first may have gone through.
 */
async function steadyFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
  const read = method === 'GET' || method === 'HEAD';
  for (let attempt = 1; ; attempt++) {
    const waited = AbortSignal.timeout(WAIT_MS);
    try {
      const res = await fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, waited]) : waited });
      if (!read || res.status < 502 || res.status > 504 || attempt === 3) return res;
    } catch (error) {
      if (!read || attempt === 3 || init?.signal?.aborted || waited.aborted) throw error;
    }
    await new Promise((wait) => setTimeout(wait, 300 * attempt));
  }
}

/**
 * Supabase as one person, from their token: for cached reads (unstable_cache), which cannot read cookies. Their read
 * rules still apply.
 */
export function clientFor(token: string) {
  return createReader(env('NEXT_PUBLIC_SUPABASE_URL'), env('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'), {
    global: { fetch: steadyFetch, headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Who is signed in and their token, read from the session cookie (checked locally, no trip to Supabase). */
export async function signedIn(db: Awaited<ReturnType<typeof createClient>>): Promise<{ userId: string; token: string } | null> {
  const [{ data: claims }, { data: session }] = await Promise.all([db.auth.getClaims(undefined, { jwks: SIGNING_KEYS }), db.auth.getSession()]);
  const userId = claims?.claims.sub;
  const token = session.session?.access_token;
  return userId && token ? { userId, token } : null;
}

/** Supabase as the signed-in user: every query goes through row level security. */
export async function createClient() {
  const cookieStore = await cookies();
  return createServerClient(env('NEXT_PUBLIC_SUPABASE_URL'), env('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'), {
    global: { fetch: steadyFetch },
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (cookiesToSet) => {
        try {
          for (const { name, value, options } of cookiesToSet) cookieStore.set(name, value, options);
        } catch {
          // Server Components cannot set cookies; the proxy refreshes the session instead.
        }
      },
    },
  });
}
