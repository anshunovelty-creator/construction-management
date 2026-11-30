-- Deleting a person (owner decision 2026-11-30): their PF switches and salary opening balance are settings, not history,
-- so they go into the recycle bin with the person and come back with them. Real history (typed months, salary money,
-- report attendance, ledger entries) still refuses the delete; the change page lists what is left.

create or replace function app_bin_delete(p_kind text, p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  k record;
  v_role app_role := app_my_role();
  v_row jsonb;
  v_lines jsonb := '[]';
begin
  select * into k from app_bin_kind(p_kind);
  if k.tbl is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if not (v_role = 'owner' or (p_kind = 'labour-workers' and v_role in ('office', 'labour'))) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_kind = 'labour-workers' and exists (select 1 from labour_months where worker_id = p_id) then
    raise exception 'has_months';
  end if;
  execute format('select to_jsonb(x) from %I x where id = $1', k.tbl) into v_row using p_id;
  if v_row is null then
    raise exception 'not_found';
  end if;
  if k.child is not null then
    execute format('select coalesce(jsonb_agg(jsonb_build_object(''table'', %L, ''row'', to_jsonb(x))), ''[]'') from %I x where %I = $1',
      k.child, k.child, k.link) into v_lines using p_id;
    execute format('delete from %I where %I = $1', k.child, k.link) using p_id;
  end if;
  -- A person's settings go into the bin with them: PF switches and the salary opening balance.
  if k.tbl = 'parties' then
    v_lines := v_lines
      || (select coalesce(jsonb_agg(jsonb_build_object('table', 'salary_pf', 'row', to_jsonb(x))), '[]') from salary_pf x where party_id = p_id)
      || (select coalesce(jsonb_agg(jsonb_build_object('table', 'salary_openings', 'row', to_jsonb(x))), '[]') from salary_openings x where party_id = p_id);
    delete from salary_pf where party_id = p_id;
    delete from salary_openings where party_id = p_id;
  end if;
  execute format('delete from %I where id = $1', k.tbl) using p_id;
  insert into recycle_bin (kind, record_id, name, rows, deleted_by)
  values (p_kind, p_id,
    coalesce(v_row ->> 'name', concat_ws(' ', v_row ->> 'section', ((v_row ->> 'rate_bp')::numeric / 100)::text || '%')),
    jsonb_build_array(jsonb_build_object('table', k.tbl, 'row', v_row)) || v_lines,
    auth.uid());
  -- Kept for 30 days.
  delete from recycle_bin where deleted_at < now() - interval '30 days';
end $$;
