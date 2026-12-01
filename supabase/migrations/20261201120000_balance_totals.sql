-- Stored balances (2026-12-01): `balances` added up every ledger line on each read. balance_totals keeps the same sums,
-- added to as each line is posted (lines are never changed or deleted; a cancel posts the opposite lines, which the
-- same trigger adds). Only the owner reads it: a stored sum cannot repeat the per-entry rules that decide what office
-- staff and supervisors may see, so for them `balances` still adds up the lines they can see. Same columns as before,
-- so nothing that reads `balances` changes. The checks at commit (cash, each firm balancing) still read the lines.

create table balance_totals as
  select account, firm_id, counter_firm_id, money_account_id, party_id, site_id, work_order_id, cost_head,
         sum(amount_paise)::bigint as amount_paise
  from entry_lines
  group by account, firm_id, counter_firm_id, money_account_id, party_id, site_id, work_order_id, cost_head;
alter table balance_totals alter column amount_paise set not null;
alter table balance_totals add constraint balance_totals_key
  unique nulls not distinct (account, firm_id, counter_firm_id, money_account_id, party_id, site_id, work_order_id, cost_head);

alter table balance_totals enable row level security;
create policy balance_totals_read on balance_totals for select using ((select app_is_owner()));
grant select on balance_totals to authenticated;

create function balance_totals_add() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into balance_totals as b (account, firm_id, counter_firm_id, money_account_id, party_id, site_id, work_order_id, cost_head, amount_paise)
  values (new.account, new.firm_id, new.counter_firm_id, new.money_account_id, new.party_id, new.site_id, new.work_order_id, new.cost_head, new.amount_paise)
  on conflict on constraint balance_totals_key do update set amount_paise = b.amount_paise + excluded.amount_paise;
  return null;
end $$;
create trigger entry_lines_balance_totals after insert on entry_lines for each row execute function balance_totals_add();

create or replace view balances with (security_invoker = true) as
  select account, firm_id, counter_firm_id, money_account_id, party_id, site_id, work_order_id, cost_head, amount_paise
  from balance_totals
  where (select app_is_owner()) and amount_paise <> 0
  union all
  select account, firm_id, counter_firm_id, money_account_id, party_id, site_id, work_order_id, cost_head,
         sum(amount_paise)::bigint
  from entry_lines
  where not coalesce((select app_is_owner()), false)
  group by account, firm_id, counter_firm_id, money_account_id, party_id, site_id, work_order_id, cost_head
  having sum(amount_paise) <> 0;
