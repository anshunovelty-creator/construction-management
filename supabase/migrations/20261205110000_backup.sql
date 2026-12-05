-- Export all data for backups (owner decision 2026-12-04): every table of the app, whole, for the owner (the super-admin
-- is an owner too). Read past the read rules so nothing is left out, which is why only an owner may call it. Each table
-- comes with its own count, so the download can prove it holds every row.
create function app_backup()
returns table (table_name text, row_count bigint, rows jsonb)
language plpgsql stable security definer set search_path = public as $$
declare
  t text;
begin
  if not app_is_owner() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  for t in select tablename from pg_tables where schemaname = 'public' order by tablename loop
    table_name := t;
    execute format('select count(*), coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from %I x', t) into row_count, rows;
    return next;
  end loop;
end $$;

revoke execute on function app_backup() from public, anon;
grant execute on function app_backup() to authenticated;
