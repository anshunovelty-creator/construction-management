-- Typed lines and the super-admin, part 2 (owner decision 2026-12-04).
--
-- 1. A typed line (daily report work done, material used, attendance, other cost; stock arrival; asset move; rental;
--    machine service or paper; salary or labour money line) can be taken off by whoever typed it, on the day they typed
--    it, if no money has been paid for it. Any other line, and any paid line, only by the super-admin. This replaces
--    "owner and office remove any line at any time". The rule lives in one place, app_remove_line; the app no longer
--    deletes these rows itself.
-- 2. A line taken off goes to the Recycle bin (kind 'line-<table>'), from where the super-admin can put it back. A paid
--    line is not kept there: taking it off deletes its payment (the existing *_removed triggers), which the super-admin
--    sees again under Deleted entries.
-- 3. The super-admin can delete an entry ticked in Match with bank in one step: the tick goes with it.

-- The typed tables whose rows app_remove_line takes off.
create function app_line_table(p_table text) returns boolean
language sql immutable as $$
  select p_table in ('work_done', 'material_use', 'labour_day', 'other_cost', 'stock_in', 'asset_moves', 'rentals',
    'machine_services', 'salary_money', 'labour_money')
$$;

-- What the line was, in a few words, for the Recycle bin's list.
create function app_line_name(p_table text, r jsonb) returns text
language sql stable security definer set search_path = public as $$
  select concat_ws(' · ',
    case p_table
      when 'work_done' then r ->> 'activity'
      when 'material_use' then concat_ws(' ', (select name from materials where id = (r ->> 'material_id')::uuid), r ->> 'quantity')
      when 'labour_day' then (select name from parties where id = (r ->> 'party_id')::uuid)
      when 'other_cost' then concat_ws(' ', r ->> 'description', '₹' || ((r ->> 'amount_paise')::numeric / 100)::text)
      when 'stock_in' then concat_ws(' ', (select name from materials where id = (r ->> 'material_id')::uuid), r ->> 'quantity')
      when 'asset_moves' then concat_ws(' ', (select name from materials where id = (r ->> 'material_id')::uuid), r ->> 'quantity')
      when 'rentals' then r ->> 'item'
      when 'machine_services' then concat_ws(' ', (select name from machines where id = (r ->> 'machine_id')::uuid), coalesce(r ->> 'kind', 'service'))
      when 'salary_money' then concat_ws(' ', (select name from parties where id = (r ->> 'party_id')::uuid), r ->> 'kind', '₹' || ((r ->> 'amount_paise')::numeric / 100)::text)
      when 'labour_money' then concat_ws(' ', (select name from labour_workers where id = (r ->> 'worker_id')::uuid), r ->> 'kind', '₹' || ((r ->> 'amount_paise')::numeric / 100)::text)
    end,
    (select name from sites where id = (r ->> 'site_id')::uuid),
    to_char(coalesce(r ->> 'work_date', r ->> 'use_date', r ->> 'in_date', r ->> 'move_date', r ->> 'rented_on',
      r ->> 'service_date', r ->> 'money_date')::date, 'DD Mon YYYY'))
$$;

-- Takes a typed line off. The super-admin: any line. Anyone else: an unpaid line they typed, on the day they typed it
-- (India time). Unpaid lines go to the Recycle bin; a paid line takes its payment with it (the *_removed triggers).
create function app_remove_line(p_table text, p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_row jsonb;
  v_paid boolean;
begin
  if not app_line_table(p_table) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  execute format('select to_jsonb(x) from %I x where id = $1', p_table) into v_row using p_id;
  if v_row is null then
    raise exception 'not_found';
  end if;
  v_paid := v_row ->> 'entry_id' is not null;
  if not app_is_superadmin() and (
    (v_row ->> 'created_by')::uuid is distinct from auth.uid()
    or ((v_row ->> 'created_at')::timestamptz at time zone 'Asia/Kolkata')::date <> (now() at time zone 'Asia/Kolkata')::date
    or v_paid
  ) then
    raise exception 'only_superadmin_remove' using errcode = '42501';
  end if;
  if not v_paid then
    insert into recycle_bin (kind, record_id, name, rows, deleted_by)
    values ('line-' || p_table, p_id, coalesce(app_line_name(p_table, v_row), p_table),
      jsonb_build_array(jsonb_build_object('table', p_table, 'row', v_row)), auth.uid());
  end if;
  execute format('delete from %I where id = $1', p_table) using p_id;
end $$;
revoke execute on function app_remove_line(text, uuid) from public, anon;
grant execute on function app_remove_line(text, uuid) to authenticated;
revoke execute on function app_line_name(text, jsonb) from public, anon, authenticated;

-- The app takes these rows off only through app_remove_line (and the database's own steps, which run as its owner).
-- Restrictive: added to the existing remove rules, so no signed-in person deletes them directly any more.
create policy work_done_remove_by_function on work_done as restrictive for delete to authenticated using (false);
create policy material_use_remove_by_function on material_use as restrictive for delete to authenticated using (false);
create policy labour_day_remove_by_function on labour_day as restrictive for delete to authenticated using (false);
create policy other_cost_remove_by_function on other_cost as restrictive for delete to authenticated using (false);
create policy stock_in_remove_by_function on stock_in as restrictive for delete to authenticated using (false);
create policy asset_moves_remove_by_function on asset_moves as restrictive for delete to authenticated using (false);
create policy rentals_remove_by_function on rentals as restrictive for delete to authenticated using (false);
create policy machine_services_remove_by_function on machine_services as restrictive for delete to authenticated using (false);
create policy salary_money_remove_by_function on salary_money as restrictive for delete to authenticated using (false);
create policy labour_money_remove_by_function on labour_money as restrictive for delete to authenticated using (false);

-- The Recycle bin takes a removed line from anyone app_remove_line lets through; everything else stays super-admin only.
-- (Nobody can write to the bin directly: it has no insert rule, only the database's own functions do.)
create or replace function recycle_bin_superadmin_only() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not app_is_superadmin() and not (tg_op = 'INSERT' and new.kind like 'line-%') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;

-- The Stock page shows the remove button only on a line the person may take off, so it needs when the line was typed.
create or replace view stock_in_rows with (security_invoker = true) as
  select i.id, i.site_id, i.in_date as entry_date, i.material_id, i.quantity, i.rate_paise,
    round(i.quantity * i.rate_paise::numeric)::bigint as amount_paise, i.note, i.created_by, i.created_at
  from stock_in i
  join materials m on m.id = i.material_id
  where m.item_kind = 'consumable';
create or replace view asset_in_rows with (security_invoker = true) as
  select i.id, i.site_id, i.in_date as entry_date, i.material_id, i.quantity, i.rate_paise,
    round(i.quantity * i.rate_paise::numeric)::bigint as amount_paise, i.note, i.created_by, i.created_at
  from stock_in i
  join materials m on m.id = i.material_id
  where m.item_kind = 'asset';

-- Deletes an entry ticked in Match with bank: the tick goes first, in the same step. Super-admin only.
create function app_untick_and_delete(p_entry_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not app_is_superadmin() then
    raise exception 'only the super-admin can delete or change entries' using errcode = '42501';
  end if;
  delete from bank_ticks where entry_id = p_entry_id;
  return app_reverse_entry(p_entry_id, p_reason);
end $$;
revoke execute on function app_untick_and_delete(uuid, text) from public, anon;
grant execute on function app_untick_and_delete(uuid, text) to authenticated;
