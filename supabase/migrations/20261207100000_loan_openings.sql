-- Money borrowed before the app (owner decision 2026-12-07): an opening entry naming the lender, against the loan account.
-- It moves no bank or cash, so money_rows leaves it out; this view gives each live one to the Borrowed money pages.
create view loan_openings with (security_invoker = true) as
select e.id as entry_id, e.serial, e.entry_date, e.party_id, l.firm_id, e.reference, e.narration, e.created_at,
  (-sum(l.amount_paise))::bigint as amount_paise
from entries e
join entry_lines l on l.entry_id = e.id and l.account = 'loan'
join entry_status s on s.entry_id = e.id
where e.entry_type = 'opening' and s.status in ('verified', 'unverified')
group by e.id, l.firm_id;

grant select on loan_openings to authenticated;
