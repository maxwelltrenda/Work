-- Thermostats: the building's Honeywell Home (Resideo) Wi-Fi thermostats, read and set from the app.
-- The Edge Function "honeywell" does all talking to Honeywell. Honeywell's app key and secret are
-- Edge Function secrets (HONEYWELL_KEY / HONEYWELL_SECRET); the sign-in it gets back lives only in
-- thermostat_auth, which no one but the service role can read.

create or replace function can_control_thermostats() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(my_role() in ('admin', 'fac_admin', 'maintenance'), false)
$$;
revoke execute on function can_control_thermostats() from public, anon;
grant execute on function can_control_thermostats() to authenticated;

-- The one Honeywell sign-in (service role only).
create table if not exists thermostat_auth (
  id int primary key default 1 check (id = 1),
  access_token text,
  refresh_token text,
  expires_at timestamptz,
  oauth_state text,
  state_at timestamptz,
  connected_by text,
  connected_at timestamptz
);
alter table thermostat_auth enable row level security;
revoke all on thermostat_auth from public, anon, authenticated;

-- Last reading of each thermostat (written only by the Edge Function).
create table if not exists thermostats (
  device_id text primary key,
  location_id text not null,
  location_name text,
  name text not null,
  indoor numeric,
  units text,
  mode text,
  heat_sp numeric,
  cool_sp numeric,
  hold text,
  alive boolean,
  min_heat numeric,
  max_heat numeric,
  min_cool numeric,
  max_cool numeric,
  modes text[],
  updated_at timestamptz not null default now()
);
alter table thermostats enable row level security;
revoke all on thermostats from public, anon, authenticated;
grant select on thermostats to authenticated;
drop policy if exists thermostats_read on thermostats;
create policy thermostats_read on thermostats for select to authenticated using (can_see_boards());

-- Who changed what (written only by the Edge Function).
create table if not exists thermostat_log (
  id bigint generated always as identity primary key,
  device_id text,
  name text,
  member_id uuid,
  who text,
  change text not null,
  at timestamptz not null default now()
);
alter table thermostat_log enable row level security;
revoke all on thermostat_log from public, anon, authenticated;
grant select on thermostat_log to authenticated;
drop policy if exists thermostat_log_read on thermostat_log;
create policy thermostat_log_read on thermostat_log for select to authenticated using (can_see_boards());
create index if not exists thermostat_log_at on thermostat_log (at desc);

-- Is Honeywell connected? (No tokens leave the table.)
create or replace function thermostats_connected() returns boolean
language sql stable security definer set search_path = public as $$
  select can_see_boards() and exists (select 1 from thermostat_auth where refresh_token is not null)
$$;
revoke execute on function thermostats_connected() from public, anon;
grant execute on function thermostats_connected() to authenticated;
