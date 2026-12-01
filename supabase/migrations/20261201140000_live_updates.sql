-- Live updates (2026-12-01): when someone saves, other people's open pages refresh by themselves (LiveRefresh in the app
-- layout), so pages can be kept for five minutes without showing old figures. Each change is sent only to those whose
-- read rules let them see it. Skipped where Supabase's live updates are not set up (the test database).
do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then return; end if;
  foreach t in array array['entries', 'entry_events', 'labour_day', 'material_use', 'work_done', 'other_cost', 'report_note', 'stock_in',
    'salary_months', 'salary_money', 'labour_months', 'labour_money', 'parties', 'sites', 'money_accounts', 'bank_ticks', 'cash_counts', 'books_locks'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
