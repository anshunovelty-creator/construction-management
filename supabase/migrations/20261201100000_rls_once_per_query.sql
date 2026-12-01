-- Speed (2026-12-01): every read rule called app_my_role(), app_is_owner(), auth.uid() and the row checks
-- (app_can_see_entry, app_has_site, app_has_firm) once per row. They are security definer, so Postgres cannot fold
-- them into the query, and a view such as money_rows took 280 ms for the owner against 8 ms without the rules.
-- Same rules, same answers, asked once per query instead:
--   * a call with no row argument is wrapped in (select …), which Postgres works out once per query;
--   * a row check is preceded by the cheap answer it gives anyway (owner sees every entry and firm; owner and office
--     see every site), so the per-row call runs only for the people it can still say no to.
-- Rewrites the text of every policy in public; run once, as migrations are.
do $$
declare
  p record;
  q text;
  w text;
  fix constant text[][] := array[
    -- no row argument: once per query
    array['app_my_role\(\)', '(select app_my_role())'],
    array['app_is_owner\(\)', '(select app_is_owner())'],
    array['app_labour_access\(\)', '(select app_labour_access())'],
    array['auth\.uid\(\)', '(select auth.uid())'],
    -- row checks: the answer they would give anyway goes first
    array['app_can_see_entry\(([a-z_.]+)\)', '((select app_is_owner()) or app_can_see_entry(\1))'],
    array['app_has_firm\(([a-z_.]+)\)', '((select app_is_owner()) or app_has_firm(\1))'],
    -- app_has_site: owner and office every site, a supervisor the sites given to them, anyone else none.
    array['app_has_site\(([a-z_.]+)\)', '((select app_my_role()) = any (array[''owner'', ''office'']::app_role[]) or ((select app_my_role()) = ''supervisor'' and \1 in (select us.site_id from public.user_sites us where us.user_id = (select auth.uid()))))']
  ];
  i int;
begin
  for p in select policyname, tablename, qual, with_check from pg_policies where schemaname = 'public' loop
    q := p.qual;
    w := p.with_check;
    for i in 1 .. array_length(fix, 1) loop
      q := regexp_replace(q, fix[i][1], fix[i][2], 'g');
      w := regexp_replace(w, fix[i][1], fix[i][2], 'g');
    end loop;
    if q is distinct from p.qual then
      execute format('alter policy %I on public.%I using (%s)', p.policyname, p.tablename, q);
    end if;
    if w is distinct from p.with_check then
      execute format('alter policy %I on public.%I with check (%s)', p.policyname, p.tablename, w);
    end if;
  end loop;
end $$;
