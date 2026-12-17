-- Campus Events, phase 1: rooms with their guides, departments, every campus
-- event moved from Notion, and a read-only copy of Planning Center's rooms and
-- bookings (the master calendar). People browse it in the Facilities app
-- (Campus tab). Requests still go through Notion until phase 2.
--
-- Fort Worth only to start; every room, department and event carries a campus
-- so the other campuses can be switched on later.
-- Nothing here is written from the page: the import runs as the service role,
-- and Planning Center is copied by the Edge Function pco-calendar.

-- Who can look: Facilities staff (not the kiosk), Oversight, and the Events team.
create or replace function ce_can_view() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from team_members
    where active and email is not null and lower(email) = lower(auth.jwt() ->> 'email')
      and (role in ('admin', 'fac_admin', 'member', 'maintenance', 'custodian', 'oversight') or events_role is not null)
  )
$$;
revoke execute on function ce_can_view() from public, anon;
grant execute on function ce_can_view() to authenticated;

create table ce_rooms (
  id bigserial primary key,
  campus text not null default 'Fort Worth' check (campus in ('Fort Worth', 'East Fort Worth', 'Waco', 'Dallas')),
  name text not null check (length(name) between 1 and 120),
  kind text not null default 'event' check (kind in ('event', 'shared', 'storage', 'outdoor', 'kitchen', 'kids', 'other')),
  capacity_text text,
  cap_min int check (cap_min >= 0),
  cap_max int check (cap_max >= 0),
  supplies_location text,
  notes text,
  furniture jsonb not null default '{}',
  guide_md text,                       -- the room guide, Markdown
  checklists jsonb not null default '[]', -- [{title, steps:[...]}]: "Leave it Sunday Ready"
  aliases text[] not null default '{}',   -- room names as written on old Notion requests
  verified_on date,
  notion_id text unique,
  pco_resource_id text,
  sort int not null default 100,
  active boolean not null default true,
  updated_at timestamptz not null default now(),
  unique (campus, name)
);

-- Setup options per room (from Notion's Event Pricing). Fees come later.
create table ce_setups (
  id bigserial primary key,
  room_id bigint references ce_rooms(id) on delete cascade,
  name text not null,
  notes text,
  own_team_allowed boolean not null default false,
  fee numeric(10, 2) check (fee >= 0),
  fees jsonb not null default '{}',
  notion_id text unique
);

create table ce_departments (
  id bigserial primary key,
  campus text not null default 'Fort Worth',
  name text not null unique,
  aliases text[] not null default '{}',
  training text,
  stakeholder text,
  notion_id text unique,
  active boolean not null default true
);

-- One row per campus event or master event.
create table ce_events (
  id bigserial primary key,
  campus text not null default 'Fort Worth',
  kind text not null default 'campus' check (kind in ('campus', 'master')),
  title text not null,
  status text not null check (status in ('waiting', 'approved', 'approved_changes', 'declined', 'cancelled', 'moved', 'date_moved', 'duplicate', 'master')),
  starts_at timestamptz,
  ends_at timestamptz,
  all_day boolean not null default false,
  day date not null,           -- first day, Central time
  end_day date,
  setup_time text,
  room_ids bigint[] not null default '{}',
  room_names text[] not null default '{}',  -- as written in Notion
  department_id bigint references ce_departments(id),
  department_name text,
  attendance text,
  open_to_public text,
  request_types text[] not null default '{}',
  support text[] not null default '{}',
  pco_entered boolean,
  details jsonb not null default '{}',   -- the rest of the form's answers
  source text not null default 'notion',
  notion_id text unique,
  submitted_on date,
  created_at timestamptz not null default now()
);
create index ce_events_day on ce_events (day);
create index ce_events_rooms on ce_events using gin (room_ids);

-- Contact details are kept apart so only admins can read them.
create table ce_event_contacts (
  event_id bigint primary key references ce_events(id) on delete cascade,
  contact_name text,
  contact_email text,
  stakeholder text
);

-- Planning Center (the master calendar), copied every hour.
create table pco_rooms (
  id text primary key,
  name text not null,
  path_name text,
  campus text,
  room_id bigint references ce_rooms(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table pco_bookings (
  id text primary key,
  instance_id text,
  event_id text,
  name text,
  resource_id text,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  approval text check (approval in ('A', 'P', 'R')),
  updated_at timestamptz not null default now()
);
create index pco_bookings_time on pco_bookings (starts_at);
create index pco_bookings_resource on pco_bookings (resource_id);

create table ce_config (
  id int primary key default 1 check (id = 1),
  pco_last_sync timestamptz,
  pco_error text,
  pco_counts jsonb
);
insert into ce_config (id) values (1) on conflict do nothing;

-- ---- Row Level Security: look only; no writes from the page in phase 1 ----
alter table ce_rooms enable row level security;
alter table ce_setups enable row level security;
alter table ce_departments enable row level security;
alter table ce_events enable row level security;
alter table ce_event_contacts enable row level security;
alter table pco_rooms enable row level security;
alter table pco_bookings enable row level security;
alter table ce_config enable row level security;

create policy ce_view on ce_rooms for select to authenticated using (ce_can_view());
create policy ce_view on ce_setups for select to authenticated using (ce_can_view());
create policy ce_view on ce_departments for select to authenticated using (ce_can_view());
create policy ce_view on ce_events for select to authenticated using (ce_can_view());
create policy ce_view on pco_rooms for select to authenticated using (ce_can_view());
create policy ce_view on pco_bookings for select to authenticated using (ce_can_view());
create policy ce_view on ce_config for select to authenticated using (ce_can_view());
create policy ce_admin_view on ce_event_contacts for select to authenticated using (is_team_admin());

revoke all on ce_rooms, ce_setups, ce_departments, ce_events, ce_event_contacts, pco_rooms, pco_bookings, ce_config from anon;
grant select on ce_rooms, ce_setups, ce_departments, ce_events, ce_event_contacts, pco_rooms, pco_bookings, ce_config to authenticated;

-- "Refresh now" for admins: ask pco-calendar to copy Planning Center.
create or replace function ce_pco_refresh() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_team_admin() then raise exception 'Admins only'; end if;
  perform net.http_post(url := 'https://cwuzlpgicxymezvghqgn.supabase.co/functions/v1/pco-calendar',
    body := '{}'::jsonb, headers := '{"Content-Type": "application/json"}'::jsonb);
end $$;
revoke execute on function ce_pco_refresh() from public, anon;
grant execute on function ce_pco_refresh() to authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'ce-pco-calendar';
select cron.schedule('ce-pco-calendar', '23 * * * *',
  $$select net.http_post(url := 'https://cwuzlpgicxymezvghqgn.supabase.co/functions/v1/pco-calendar', body := '{}'::jsonb, headers := '{"Content-Type": "application/json"}'::jsonb)$$);
