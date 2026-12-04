-- Super-admin (owner decision 2026-12-04, spec docs/superpowers/specs/2026-12-04-super-admin-and-access-design.md).
-- A mark on an owner login, used by the admin only to delete and remove: deleting (cancelling) or changing (replacing)
-- an entry, and putting records into or taking them out of the Recycle bin. Everything else an owner does stays the same,
-- so every existing owner check lets the super-admin through untouched.

alter table profiles add column is_superadmin boolean not null default false;
alter table profiles add constraint profiles_superadmin_is_owner check (not is_superadmin or role = 'owner');

create function app_is_superadmin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_superadmin from profiles where user_id = auth.uid() and is_active), false)
$$;
grant execute on function app_is_superadmin() to authenticated;

-- Only a super-admin makes a super-admin or changes one (name, role, switched off), and the last active one stays.
-- Work done straight in the database (no signed-in user) may, which is how the first one is made.
create function profiles_guard_superadmin() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.is_superadmin and not app_is_superadmin() then
      raise exception 'only a super-admin can make a super-admin' using errcode = '42501';
    end if;
    return new;
  end if;
  if (old.is_superadmin or new.is_superadmin) and row(old.*) is distinct from row(new.*) and not app_is_superadmin() then
    raise exception 'only a super-admin can change a super-admin' using errcode = '42501';
  end if;
  if old.is_superadmin and old.is_active and not (new.is_superadmin and new.is_active) and not exists (
    select 1 from profiles where user_id <> old.user_id and is_superadmin and is_active
  ) then
    raise exception 'the last super-admin cannot be switched off';
  end if;
  return new;
end $$;
create trigger profiles_guard_superadmin before insert or update on profiles
  for each row execute function profiles_guard_superadmin();

-- Deleting or changing an entry is the super-admin's alone. The app's own steps that replace an entry keep working for
-- whoever may do them today: an opening balance changed or taken off, Labour supplied confirmed again, and Money not
-- yet known sorted out.
create or replace function app_assert_can_cancel(p_entry_id uuid) returns void
language plpgsql stable security definer set search_path = public as $$
declare
  v_role app_role := app_assert_signed_in();
  v_entry entries%rowtype;
  v_lock date := current_lock_date();
begin
  select * into v_entry from entries where id = p_entry_id;
  if not found or not app_can_see_entry(p_entry_id) then
    raise exception 'entry % not found', p_entry_id;
  end if;
  if not app_is_superadmin() and v_entry.entry_type not in ('opening', 'labour_supplied', 'not_yet_known') then
    raise exception 'only the super-admin can delete or change entry %', v_entry.serial using errcode = '42501';
  end if;
  if v_role = 'owner' then
    return;
  end if;
  if exists (select 1 from entry_events where entry_id = p_entry_id and kind = 'verified') then
    raise exception 'entry % is verified; only the owner can change it', v_entry.serial;
  end if;
  if v_lock is not null and v_entry.entry_date <= v_lock then
    raise exception 'entry % is in locked books; only the owner can change it', v_entry.serial;
  end if;
  if v_entry.created_by <> auth.uid() and v_role <> 'office' then
    raise exception 'you cannot change entry %', v_entry.serial;
  end if;
  if v_role = 'office' and exists (
    select 1 from entry_lines where entry_id = p_entry_id and firm_id is not null and not app_has_firm(firm_id)
  ) then
    raise exception 'entry % is in another firm''s books too; someone with both firms must change it', v_entry.serial;
  end if;
end $$;

-- Rejecting takes an entry out of the books too, so it is the super-admin's as well (the app no longer offers it).
create or replace function app_reject_entry(p_entry_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform app_assert_can_review(p_entry_id);
  if not app_is_superadmin() then
    raise exception 'only the super-admin can delete or change entries' using errcode = '42501';
  end if;
  return reject_entry(p_entry_id, auth.uid(), p_reason);
end $$;

-- Every delete, restore and empty of the Recycle bin goes through this table, so one guard covers them all.
create function recycle_bin_superadmin_only() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not app_is_superadmin() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;
create trigger recycle_bin_superadmin_only before insert or delete on recycle_bin
  for each row execute function recycle_bin_superadmin_only();
