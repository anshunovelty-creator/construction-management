-- Who bills whom between our firms (owner decision 2026-12-04). A link says one firm (supplier) may send bills to another
-- (taker); switched on, the two firms see each other's running account, pay and receive between them, and the supplier
-- may bill the taker (never the other way unless that link is on too). With no link on either way, the pair is hidden
-- everywhere. Switched on and off from Setup → Firms by the owner; the app refuses switching off a pair that still owes.
create table firm_links (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references firms (id),
  taker_id uuid not null references firms (id),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint firm_links_two_firms check (supplier_id <> taker_id),
  constraint firm_links_once unique (supplier_id, taker_id)
);

alter table firm_links enable row level security;
create policy firm_links_read on firm_links for select to authenticated using ((select app_my_role()) <> 'labour');
create policy firm_links_owner on firm_links for all to authenticated using ((select app_is_owner())) with check ((select app_is_owner()));
grant select, insert, update on firm_links to authenticated;

create trigger firm_links_audit after insert or update or delete on firm_links
  for each row execute function log_master_change('id');

-- Links for the pairs already in the books: each way something was billed (a bill, machine rent or labour supplied:
-- the supplier's line is above zero). A pair that only moved money gets a link from the firm that runs labour, or both
-- ways when neither does, so nothing already there is hidden.
insert into firm_links (supplier_id, taker_id)
select distinct l.firm_id, l.counter_firm_id
from entry_lines l join entries e on e.id = l.entry_id
where l.account = 'inter_firm' and l.amount_paise > 0 and e.entry_type in ('firm_bill', 'machine_rent', 'labour_supplied')
on conflict do nothing;

with pairs as (
  select distinct least(firm_id, counter_firm_id) as a, greatest(firm_id, counter_firm_id) as b
  from entry_lines where account = 'inter_firm' and counter_firm_id is not null
), bare as (
  select p.a, p.b from pairs p
  where not exists (select 1 from firm_links k where (k.supplier_id, k.taker_id) in ((p.a, p.b), (p.b, p.a)))
)
insert into firm_links (supplier_id, taker_id)
select s, t from bare
join firms fa on fa.id = bare.a join firms fb on fb.id = bare.b
cross join lateral (values (bare.a, bare.b), (bare.b, bare.a)) as v (s, t)
where (not fa.runs_labour and not fb.runs_labour) or (s = fa.id and fa.runs_labour) or (s = fb.id and fb.runs_labour)
on conflict do nothing;
