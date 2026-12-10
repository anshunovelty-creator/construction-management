-- Who last saved a row (2026-12-10), for live updates only. LiveRefresh skips changes made by the person looking at
-- the page, as their own save already refreshed it; these five tables recorded no one, so every save of a monthly sheet
-- (Skill, Labour payment) or a party, site or bank refreshed the saver's own page a second time, a full page load on
-- Vercel each. Filled by the database on insert and update; empty for anything saved by the app's own server key and
-- for rows restored from the Recycle bin that were deleted before this column existed.

create function app_set_changed_by() returns trigger
language plpgsql set search_path = public as $$
begin
  -- A save that changes nothing keeps the row as it was, so the change log still skips it.
  if tg_op = 'UPDATE' and new is not distinct from old then
    return new;
  end if;
  new.changed_by := auth.uid();
  return new;
end;
$$;

alter table salary_months add column changed_by uuid;
alter table labour_months add column changed_by uuid;
alter table parties add column changed_by uuid;
alter table sites add column changed_by uuid;
alter table money_accounts add column changed_by uuid;

create trigger salary_months_changed_by before insert or update on salary_months for each row execute function app_set_changed_by();
create trigger labour_months_changed_by before insert or update on labour_months for each row execute function app_set_changed_by();
create trigger parties_changed_by before insert or update on parties for each row execute function app_set_changed_by();
create trigger sites_changed_by before insert or update on sites for each row execute function app_set_changed_by();
create trigger money_accounts_changed_by before insert or update on money_accounts for each row execute function app_set_changed_by();
