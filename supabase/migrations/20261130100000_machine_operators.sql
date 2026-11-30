-- AJAX machine operators (owner decision 2026-11-30): staff on a fixed salary, paid by the firm that runs the machines,
-- not tied to one machine. They are staff with a tick, so the slip, PF, ledger and opening balance stay as for staff;
-- Salary lists them on their own Operators tab. They do not work at a site, so the daily report leaves them out.

alter table parties add column is_operator boolean not null default false;
alter table parties add constraint parties_operator_is_staff check (not is_operator or kind = 'staff');

-- The staff to mark on a daily report: operators are not site staff.
create or replace function app_site_staff()
returns table (id uuid, name text, site_id uuid, has_rate boolean, rate_paise bigint)
language sql stable security definer set search_path = public as $$
  select p.id, p.name, p.site_id, p.rate_paise is not null, p.rate_paise from parties p
  where p.kind = 'staff' and p.is_active and not p.is_operator and app_my_role() in ('owner', 'office', 'supervisor')
$$;

-- People already in the recycle bin come back with the new column filled (restore fills a missing key with null).
update recycle_bin set rows = (
  select jsonb_agg(case when part ->> 'table' = 'parties' then jsonb_set(part, '{row,is_operator}', 'false') else part end order by ord)
  from jsonb_array_elements(rows) with ordinality as e(part, ord))
where rows @> '[{"table": "parties"}]';
