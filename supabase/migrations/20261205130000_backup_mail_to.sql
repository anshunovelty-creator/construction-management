-- Who gets the weekly backup email (owner decision 2026-12-05): set by the super-admin on Admin → Backup, read by the
-- nightly backup, which signs in as the owner. One row only. Empty = the address in BACKUP_MAIL_TO.
create table backup_settings (
  id boolean primary key default true,
  mail_to text[] not null default '{}',
  updated_at timestamptz not null default now(),
  constraint backup_settings_one_row check (id)
);

alter table backup_settings enable row level security;
create policy backup_settings_read on backup_settings for select to authenticated using ((select app_is_owner()));
create policy backup_settings_superadmin on backup_settings for all to authenticated
  using ((select app_is_superadmin())) with check ((select app_is_superadmin()));
grant select, insert, update on backup_settings to authenticated;

create trigger backup_settings_audit after insert or update or delete on backup_settings
  for each row execute function log_master_change('id');
