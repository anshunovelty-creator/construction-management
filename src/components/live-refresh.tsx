'use client';

import { createBrowserClient } from '@supabase/ssr';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { env } from '@/lib/supabase/env';

/** What another person can change that a page here may show (the same list as migration 20261201140000_live_updates). */
const TABLES = ['entries', 'entry_events', 'labour_day', 'material_use', 'work_done', 'other_cost', 'report_note', 'stock_in',
  'salary_months', 'salary_money', 'labour_months', 'labour_money', 'parties', 'sites', 'money_accounts', 'bank_ticks', 'cash_counts', 'books_locks'];

/**
 * Live updates (2026-12-01): when someone else saves something this person may see, the page refreshes by itself a
 * second later. It waits while the tab is hidden or a pop-up is open, and refreshes when they come back. One's own
 * saves already refresh the page, so they are skipped. This is what lets pages be kept for five minutes (staleTimes).
 */
export function LiveRefresh() {
  const router = useRouter();
  useEffect(() => {
    const db = createBrowserClient(env('NEXT_PUBLIC_SUPABASE_URL'), env('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'));
    let timer: ReturnType<typeof setTimeout> | undefined;
    let owed = false;
    let me: string | undefined;
    const busy = () => document.hidden || document.querySelector('dialog[open]') !== null;
    const refresh = () => {
      if (busy()) {
        owed = true;
        return;
      }
      clearTimeout(timer);
      timer = setTimeout(() => (busy() ? (owed = true) : router.refresh()), 1000);
    };
    const back = () => {
      if (owed && !busy()) {
        owed = false;
        refresh();
      }
    };
    const channel = db.channel('live');
    for (const table of TABLES) {
      channel.on('postgres_changes', { event: '*', schema: 'public', table }, (change) => {
        // Who saved it: changed_by (sheets and Setup lists, 2026-12-10), actor (cancels, closed months), else who made it.
        const row = change.new as { changed_by?: string; actor?: string; created_by?: string } | null;
        const by = row?.changed_by ?? row?.actor ?? row?.created_by;
        if (!by || by !== me) refresh();
      });
    }
    let stopped = false;
    // Signed in first, so the changes come through this person's read rules.
    db.auth.getSession().then(({ data }) => {
      me = data.session?.user.id;
      if (!stopped && data.session) channel.subscribe();
    });
    document.addEventListener('visibilitychange', back);
    const poll = setInterval(back, 2000); // notices a pop-up being closed
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearInterval(poll);
      document.removeEventListener('visibilitychange', back);
      db.removeChannel(channel);
    };
  }, [router]);
  return null;
}
