-- Staff on two lists (owner decision 2026-12-07). The supervisor's daily report pays staff at a higher rate than the
-- owner pays them, so one record cannot serve both: 'report' is on the daily report only (the site's cost), 'salary'
-- is on Salary only (what is really paid), 'both' is as before. The same person may be kept once on each side, so a
-- salary record may share a name with a report one.

alter table parties add column staff_list text not null default 'both'
  check (staff_list in ('both', 'report', 'salary'));
alter table parties add constraint parties_staff_list_is_staff check (staff_list = 'both' or kind = 'staff');

alter table parties drop constraint parties_kind_name_key;
create unique index parties_kind_name_key on parties (kind, name, (staff_list = 'salary'));

-- The staff to mark on a daily report: operators are not site staff, and salary-only records are not on the report.
create or replace function app_site_staff()
returns table (id uuid, name text, site_id uuid, has_rate boolean, rate_paise bigint)
language sql stable security definer set search_path = public as $$
  select p.id, p.name, p.site_id, p.rate_paise is not null, p.rate_paise from parties p
  where p.kind = 'staff' and p.is_active and not p.is_operator and p.staff_list <> 'salary'
    and app_my_role() in ('owner', 'office', 'supervisor')
$$;

-- People already in the recycle bin come back with the new column filled (restore fills a missing key with null).
update recycle_bin set rows = (
  select jsonb_agg(case when part ->> 'table' = 'parties' then jsonb_set(part, '{row,staff_list}', '"both"') else part end order by ord)
  from jsonb_array_elements(rows) with ordinality as e(part, ord))
where rows @> '[{"table": "parties"}]';
