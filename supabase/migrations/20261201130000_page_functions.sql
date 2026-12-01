-- Fewer trips per page (2026-12-01). Each asks, in one request, what a page asked in several, and runs as the person
-- asking (security invoker), so every read rule still applies exactly as it does to the separate requests.

-- Who is asking: their profile, the firms they may read, the firms assigned to them and the working firm they saved.
-- The app still decides the working firm from these (allowedFirms, pickWorkingFirm in src/lib/firm.ts).
create function app_whoami() returns jsonb
language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'profile', (select to_jsonb(p) from profiles p where p.user_id = auth.uid()),
    'firms', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'runs_labour', f.runs_labour) order by f.name) from firms f), '[]'::jsonb),
    'assigned', coalesce((select jsonb_agg(u.firm_id) from user_firms u where u.user_id = auth.uid()), '[]'::jsonb),
    'saved', (select w.firm_id from working_firms w where w.user_id = auth.uid())
  );
$$;

-- Each of a firm's accounts with the date of its last entry (Bankbook), instead of one request per account.
create function app_last_money_dates(p_firm uuid) returns jsonb
language sql stable security invoker set search_path = public as $$
  select coalesce(jsonb_object_agg(x.money_account_id, x.entry_date), '{}'::jsonb)
  from (
    select distinct on (r.money_account_id) r.money_account_id, r.entry_date
    from money_rows r
    where r.money_account_id in (select a.id from money_accounts a where a.firm_id = p_firm)
    order by r.money_account_id, r.position desc
  ) x;
$$;

-- What each account of a firm held at the end of a day (Close a month), instead of one request per account.
create function app_money_at(p_date date) returns jsonb
language sql stable security invoker set search_path = public as $$
  select coalesce(jsonb_object_agg(x.money_account_id, x.balance_paise), '{}'::jsonb)
  from (
    select distinct on (r.money_account_id) r.money_account_id, r.balance_paise
    from money_rows r
    where r.entry_date <= p_date and r.money_account_id in (select a.id from money_accounts a where a.firm_id is not null)
    order by r.money_account_id, r.position desc
  ) x;
$$;

grant execute on function app_whoami(), app_last_money_dates(uuid), app_money_at(date) to authenticated;
