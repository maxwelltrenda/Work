-- When the Planning Center sync last ran (worked or not), so "Sync now" can show the result.
alter table sunday_config add column if not exists last_try timestamptz;
