-- Workers on two lists too (owner decision 2026-12-08, as staff on 2026-12-07). The supervisor marks workers on the daily
-- report at a higher rate than the owner pays them, so Salary → Skill is the owner's own list ('salary'), kept apart from
-- the report's ('report'). Supervisors neither see nor change the Skill list; a worker they add is on the report only.

alter table parties drop constraint parties_staff_list_is_staff;
alter table parties add constraint parties_staff_list_is_person check (staff_list = 'both' or kind in ('staff', 'worker'));

drop policy parties_read on parties;
create policy parties_read on parties for select to authenticated
  using ((select app_my_role()) <> 'labour'
    and ((select app_my_role()) <> 'supervisor' or (kind <> 'staff' and staff_list <> 'salary')));
drop policy parties_supervisor_add on parties;
create policy parties_supervisor_add on parties for insert to authenticated
  with check ((select app_my_role()) = 'supervisor' and kind = 'worker' and staff_list = 'report');
drop policy parties_supervisor_edit on parties;
create policy parties_supervisor_edit on parties for update to authenticated
  using ((select app_my_role()) = 'supervisor' and kind = 'worker' and staff_list <> 'salary')
  with check ((select app_my_role()) = 'supervisor' and kind = 'worker' and staff_list <> 'salary');
