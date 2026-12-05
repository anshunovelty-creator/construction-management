-- The day a worker or staff member left (owner decision 2026-12-05): a fixed salary counts up to that day and no further.
alter table parties add column left_on date;
alter table parties add constraint parties_left_on_people check (left_on is null or kind in ('staff', 'worker'));
alter table parties add constraint parties_left_after_start check (left_on is null or pay_from is null or left_on >= pay_from);
