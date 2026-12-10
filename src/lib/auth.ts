import { loadFailed } from '@/lib/errors';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { allowedFirms, pickWorkingFirm, type Firm } from '@/lib/firm';
import { createClient } from '@/lib/supabase/server';

export type AppRole = 'owner' | 'office' | 'supervisor' | 'labour';

export interface Profile {
  user_id: string;
  email: string;
  full_name: string;
  role: AppRole;
  is_active: boolean;
  /** An owner-level login used by the admin only to delete and change entries and to use the Recycle bin (2026-12-04). */
  is_superadmin: boolean;
}

/** The signed-in user's profile, or null when signed out or deactivated. One lookup per request. */
/** The signed-in user's id, read from their session token (checked locally, no trip to the database). */
const getUserId = cache(async (): Promise<string | null> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  return data?.claims.sub ?? null;
});

/**
 * Who is asking, in one request (app_whoami, 2026-12-01): their profile, the firms they may read (A to Z), the firms
 * assigned to them and the working firm they saved. Asked once per request and shared by everything below.
 */
const whoami = cache(async (): Promise<{ profile: Profile | null; firms: Firm[]; assigned: string[]; saved: string | null } | null> => {
  const userId = await getUserId();
  if (!userId) return null;
  const { data, error } = await (await createClient()).rpc('app_whoami');
  if (error) loadFailed(error);
  return data;
});

export const getProfile = cache(async (): Promise<Profile | null> => {
  const profile = (await whoami())?.profile;
  return profile?.is_active ? profile : null;
});

/** Every firm this person may read, A to Z. Shared by the firm switcher and labourFirmElsewhere. */
const allFirms = async (): Promise<Firm[]> => (await whoami())?.firms ?? [];

export interface WorkingFirm {
  /** The firms this person may work in, A to Z. */
  firms: Firm[];
  /** The one they are working in now. */
  firm: Firm;
}

/**
 * The firm the signed-in user is working in (the switcher at the top right), and the firms they may switch to.
 * Null for supervisors and for office staff with no firm assigned. One lookup per request.
 */
export const getWorkingFirm = cache(async (): Promise<WorkingFirm | null> => {
  const [who, profile] = await Promise.all([whoami(), getProfile()]);
  if (!who || !profile || profile.role === 'supervisor' || profile.role === 'labour') return null;
  const allowed = allowedFirms(profile.role, who.firms, who.assigned);
  const firm = pickWorkingFirm(allowed, who.saved ?? undefined);
  return firm ? { firms: allowed, firm } : null;
});

/**
 * Labour payment and the AJAX machines belong to one firm (Setup → Firms, runs_labour) and show only while working in it
 * (owner decision 2026-11-26). Null when they may be shown here; else the name of that firm ('' when none is ticked).
 */
export async function labourFirmElsewhere(): Promise<string | null> {
  const working = await getWorkingFirm();
  if (!working || working.firm.runs_labour) return null;
  return (await allFirms()).find((f) => f.runs_labour)?.name ?? '';
}

/**
 * Sends signed-out users to /login, and users without one of `roles` to the home page. A Labour login belongs to the
 * labour section alone: it passes only where a page names it, so every other page and action stays closed to it.
 */
export async function requireProfile(...roles: AppRole[]): Promise<Profile> {
  const profile = await getProfile();
  if (!profile) redirect('/login');
  if (profile.role === 'labour' && !roles.includes('labour')) redirect('/labour');
  if (roles.length > 0 && !roles.includes(profile.role)) redirect('/');
  return profile;
}

/** The super-admin alone (owner decision 2026-12-04): deleting and changing entries, and the Recycle bin. */
export async function requireSuperadmin(): Promise<Profile> {
  const profile = await requireProfile('owner');
  if (!profile.is_superadmin) redirect('/');
  return profile;
}
