-- Sunday Team app: a separate site for the Sunday Facilities team.
-- The schedule comes from Planning Center (Edge Function pco-sync): each Sunday's
-- plan, its service times and who is serving (with their position; "Lead" positions
-- are that day's leads). Each Sunday has its own chat that opens the Friday before,
-- with only that Sunday's people in it (only they get its alerts), plus a simple
-- task list and serve-time reminders.

create extension if not exists pg_cron;

alter table team_members add column if not exists sunday_role text
  check (sunday_role is null or sunday_role in ('member', 'lead'));
alter table team_members add column if not exists pco_person_id text;

-- Which Planning Center service type / team is "the Sunday team".
create table if not exists sunday_config (
  id              int primary key default 1 check (id = 1),
  service_type_id text not null default '1299722',   -- Facilities + Mantainance | FWRT
  team_id         text not null default '6021846',   -- Sunday Facilities | MC Fort Worth
  last_sync       timestamptz,
  last_error      text
);
insert into sunday_config (id) values (1) on conflict do nothing;

create table if not exists sunday_plans (
  id         text primary key,                -- Planning Center plan id
  day        date not null,
  times      jsonb not null default '[]',      -- [{id, starts_at, ends_at}] service times
  synced_at  timestamptz not null default now()
);
create index if not exists sunday_plans_day on sunday_plans (day);

create table if not exists sunday_roster (
  plan_id        text not null references sunday_plans(id) on delete cascade,
  pco_person_id  text not null,
  name           text not null,
  position       text,                         -- Lead, Maintenance Lead, Serve Team...
  status         text,                         -- confirmed | unconfirmed | declined
  declined_times jsonb not null default '[]',  -- plan time ids they can't make
  member_id      uuid references team_members(id) on delete set null,
  primary key (plan_id, pco_person_id)
);
create index if not exists sunday_roster_member on sunday_roster (member_id);

-- plan_id null = the standard list, copied onto each Sunday.
create table if not exists sunday_tasks (
  id       bigint generated always as identity primary key,
  plan_id  text references sunday_plans(id) on delete cascade,
  at       time,                                -- when in the day (6:30 Building Check)
  name     text not null check (length(name) between 1 and 200),
  note     text check (note is null or length(note) <= 500),
  done     boolean not null default false,
  done_by  text,
  done_at  timestamptz,
  sort     integer not null default 0
);
create index if not exists sunday_tasks_plan on sunday_tasks (plan_id);

create table if not exists sunday_messages (
  id          bigint generated always as identity primary key,
  plan_id     text not null references sunday_plans(id) on delete cascade,
  kind        text not null default 'chat' check (kind in ('chat', 'announcement')),
  body        text not null check (length(body) between 1 and 2000),
  author_id   uuid references team_members(id) on delete set null,
  author_name text,
  created_at  timestamptz not null default now()
);
create index if not exists sunday_messages_plan on sunday_messages (plan_id, id);

create table if not exists sunday_reminders_sent (
  plan_id   text not null references sunday_plans(id) on delete cascade,
  member_id uuid not null references team_members(id) on delete cascade,
  kind      text not null,
  sent_at   timestamptz not null default now(),
  primary key (plan_id, member_id, kind)
);

alter table notifications drop constraint if exists notifications_kind_check;
alter table notifications add constraint notifications_kind_check
  check (kind in ('out', 'in', 'low', 'done', 'assigned', 'sunday'));

-- ---------------------------------------------------------------------------
-- Who can do what
-- ---------------------------------------------------------------------------
-- Runs the Sunday app: admins, Facilities admins, and Sunday leads.
create or replace function is_sunday_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(is_team_admin() or (select sunday_role = 'lead' from team_members where id = current_member_id()), false)
$$;
-- Can open the Sunday app at all.
create or replace function can_use_sunday() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(is_sunday_staff() or (select sunday_role is not null from team_members where id = current_member_id()), false)
$$;
-- Serving on this plan (and didn't decline).
create or replace function on_sunday(p_plan text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from sunday_roster where plan_id = p_plan and member_id = current_member_id()
                  and coalesce(status, '') <> 'declined')
$$;
-- A lead on this plan.
create or replace function sunday_lead(p_plan text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from sunday_roster where plan_id = p_plan and member_id = current_member_id()
                  and position ilike '%lead%' and coalesce(status, '') <> 'declined')
$$;
-- A Sunday's chat opens the Friday before.
create or replace function sunday_chat_open(p_plan text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from sunday_plans where id = p_plan
                  and (now() at time zone 'America/Chicago')::date >= day - 2)
$$;

alter table sunday_config enable row level security;
alter table sunday_plans enable row level security;
alter table sunday_roster enable row level security;
alter table sunday_tasks enable row level security;
alter table sunday_messages enable row level security;
alter table sunday_reminders_sent enable row level security;   -- no policies: database only

drop policy if exists sunday_config_read on sunday_config;
create policy sunday_config_read on sunday_config for select to authenticated using (is_sunday_staff());
drop policy if exists sunday_plans_read on sunday_plans;
create policy sunday_plans_read on sunday_plans for select to authenticated using (can_use_sunday());
drop policy if exists sunday_roster_read on sunday_roster;
create policy sunday_roster_read on sunday_roster for select to authenticated using (can_use_sunday());
drop policy if exists sunday_tasks_read on sunday_tasks;
create policy sunday_tasks_read on sunday_tasks for select to authenticated using (can_use_sunday());
-- Staff edit the standard list and any Sunday's list; ticking is through sunday_task_done().
drop policy if exists sunday_tasks_staff on sunday_tasks;
create policy sunday_tasks_staff on sunday_tasks for all to authenticated using (is_sunday_staff()) with check (is_sunday_staff());
-- A Sunday's chat: only that Sunday's people (and staff) can read it; posting is through sunday_post().
drop policy if exists sunday_messages_read on sunday_messages;
create policy sunday_messages_read on sunday_messages for select to authenticated
  using (is_sunday_staff() or on_sunday(plan_id));


-- Sunday volunteers get a login only for the Sunday app: they see their own row
-- in team_members, not everyone's names and emails. Everyone else is unchanged.
create or replace function sees_people() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role <> 'none' or events_role is not null or media_role is not null or sunday_role = 'lead'
                     from team_members where id = current_member_id()), false)
$$;
grant execute on function sees_people() to authenticated;
alter policy team_read on team_members using (id = current_member_id() or sees_people());

revoke all on sunday_config, sunday_plans, sunday_roster, sunday_tasks, sunday_messages, sunday_reminders_sent from anon;

-- ---------------------------------------------------------------------------
-- Actions
-- ---------------------------------------------------------------------------
-- Tell a Sunday's people (except the sender) through their phones.
create or replace function sunday_notify(p_plan text, p_title text, p_body text, p_link text, p_except uuid default null)
returns void language sql security definer set search_path = public as $$
  insert into notifications (site, kind, title, body, link, member_id)
  select 'sunday', 'sunday', p_title, left(p_body, 300), p_link, r.member_id
    from sunday_roster r
   where r.plan_id = p_plan and r.member_id is not null and coalesce(r.status, '') <> 'declined'
     and r.member_id is distinct from p_except
   group by r.member_id
$$;
revoke execute on function sunday_notify(text, text, text, text, uuid) from public, anon, authenticated;

create or replace function sunday_post(p_plan text, p_body text, p_kind text default 'chat') returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := current_member_id();
  v_name text := my_name();
  v_body text := btrim(coalesce(p_body, ''));
  v_id bigint;
  v_day date;
begin
  if v_me is null then raise exception 'Not on the team list'; end if;
  if p_kind not in ('chat', 'announcement') then raise exception 'Unknown message type'; end if;
  if length(v_body) = 0 then raise exception 'Type a message first'; end if;
  if length(v_body) > 2000 then raise exception 'That message is too long'; end if;
  select day into v_day from sunday_plans where id = p_plan;
  if v_day is null then raise exception 'That Sunday is not on the schedule'; end if;
  if not (on_sunday(p_plan) or is_sunday_staff()) then raise exception 'Only that Sunday''s team can post here'; end if;
  if not sunday_chat_open(p_plan) then raise exception 'This chat opens the Friday before'; end if;
  if p_kind = 'announcement' and not (sunday_lead(p_plan) or is_sunday_staff()) then
    raise exception 'Only leads can post announcements';
  end if;
  insert into sunday_messages (plan_id, kind, body, author_id, author_name)
  values (p_plan, p_kind, v_body, v_me, v_name) returning id into v_id;
  perform sunday_notify(p_plan,
    case when p_kind = 'announcement' then 'Announcement from ' || split_part(v_name, ' ', 1)
         else split_part(v_name, ' ', 1) || ' · Sunday team chat' end,
    v_body, '#/sunchat', v_me);
  return v_id;
end $$;

create or replace function sunday_task_done(p_id bigint, p_done boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_plan text;
begin
  select plan_id into v_plan from sunday_tasks where id = p_id;
  if v_plan is null then raise exception 'Task not found'; end if;
  if not (on_sunday(v_plan) or is_sunday_staff()) then raise exception 'Only that Sunday''s team can check this off'; end if;
  update sunday_tasks set done = p_done,
         done_by = case when p_done then my_name() end,
         done_at = case when p_done then now() end
   where id = p_id;
end $$;

-- Copy the standard list onto a Sunday the first time someone opens it.
create or replace function sunday_ensure_tasks(p_plan text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not can_use_sunday() then raise exception 'No access'; end if;
  if not exists (select 1 from sunday_plans where id = p_plan) then return; end if;
  perform pg_advisory_xact_lock(hashtext('sunday_tasks:' || p_plan));
  if exists (select 1 from sunday_tasks where plan_id = p_plan) then return; end if;
  insert into sunday_tasks (plan_id, at, name, note, sort)
  select p_plan, at, name, note, sort from sunday_tasks where plan_id is null order by at nulls last, sort, id;
end $$;

-- "Sync now": ask the pco-sync function to pull the schedule.
create or replace function sunday_sync_now() returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not is_sunday_staff() then raise exception 'Only leads and admins can sync'; end if;
  perform net.http_post(url := 'https://cwuzlpgicxymezvghqgn.supabase.co/functions/v1/pco-sync',
    body := '{}'::jsonb, headers := '{"Content-Type": "application/json"}'::jsonb);
end $$;

-- Reminders, run every 10 minutes:
--  * the day before at 6 PM: "You serve tomorrow at 6:30 AM" (with that day's leads)
--  * 1 hour before their first service time
create or replace function sunday_reminders() returns void
language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_now timestamptz := now();
  v_local timestamp := now() at time zone 'America/Chicago';
  v_first timestamptz;
  v_leads text;
begin
  for r in
    select p.id, p.day, p.times, ro.member_id, ro.declined_times, ro.status
      from sunday_plans p join sunday_roster ro on ro.plan_id = p.id
     where ro.member_id is not null and coalesce(ro.status, '') <> 'declined'
       and p.day between v_local::date and v_local::date + 1
  loop
    select min((t ->> 'starts_at')::timestamptz) into v_first
      from jsonb_array_elements(r.times) t
     where not (r.declined_times ? (t ->> 'id'));
    if v_first is null then continue; end if;
    select string_agg(distinct split_part(name, ' ', 1), ', ') into v_leads
      from sunday_roster where plan_id = r.id and position ilike '%lead%' and coalesce(status, '') <> 'declined';

    if r.day = v_local::date + 1 and v_local::time >= time '18:00' then
      insert into sunday_reminders_sent (plan_id, member_id, kind) values (r.id, r.member_id, 'eve')
      on conflict do nothing;
      if found then
        insert into notifications (site, kind, title, body, link, member_id)
        values ('sunday', 'sunday', 'You serve tomorrow at ' || to_char(v_first at time zone 'America/Chicago', 'FMHH12:MI AM'),
                coalesce('Leads: ' || v_leads || '. ', '') || 'Open the Sunday team app for the plan and chat.', '#/sunday', r.member_id);
      end if;
    end if;

    if v_first - v_now between interval '0 minutes' and interval '60 minutes' then
      insert into sunday_reminders_sent (plan_id, member_id, kind) values (r.id, r.member_id, 'hour')
      on conflict do nothing;
      if found then
        insert into notifications (site, kind, title, body, link, member_id)
        values ('sunday', 'sunday', 'Serving at ' || to_char(v_first at time zone 'America/Chicago', 'FMHH12:MI AM'),
                'Starts in about an hour.' || coalesce(' Leads: ' || v_leads || '.', ''), '#/sunday', r.member_id);
      end if;
    end if;
  end loop;
end $$;
revoke execute on function sunday_reminders() from public, anon, authenticated;

revoke execute on function sunday_post(text, text, text), sunday_task_done(bigint, boolean), sunday_ensure_tasks(text), sunday_sync_now() from public, anon;
grant execute on function sunday_post(text, text, text), sunday_task_done(bigint, boolean), sunday_ensure_tasks(text), sunday_sync_now(),
  is_sunday_staff(), can_use_sunday(), on_sunday(text), sunday_lead(text), sunday_chat_open(text) to authenticated;

-- Schedules: reminders every 10 minutes; Planning Center sync every hour.
select cron.unschedule(jobid) from cron.job where jobname in ('sunday-reminders', 'sunday-pco-sync');
select cron.schedule('sunday-reminders', '*/10 * * * *', 'select public.sunday_reminders()');
select cron.schedule('sunday-pco-sync', '7 * * * *',
  $$select net.http_post(url := 'https://cwuzlpgicxymezvghqgn.supabase.co/functions/v1/pco-sync', body := '{}'::jsonb, headers := '{"Content-Type": "application/json"}'::jsonb)$$);

-- The Sunday run of the day (Custodial: 1 main lead, 3 serve team). Leads can change it in the app.
insert into sunday_tasks (plan_id, at, name, sort)
select null, x.at::time, x.name, x.sort from (values
  ('06:30', 'Building check', 1),
  ('07:30', 'PSP', 2),
  ('07:45', 'Build Culture', 3),
  ('08:30', 'All worship', 4),
  ('09:00', 'Building check', 5),
  ('09:30', 'List', 6),
  ('11:30', 'All lunch', 7),
  ('11:45', 'Team huddle', 8),
  ('13:00', 'South flip', 9),
  ('14:00', 'Kids → North, lights out', 10)
) as x(at, name, sort)
where not exists (select 1 from sunday_tasks where plan_id is null);
