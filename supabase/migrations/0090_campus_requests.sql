-- Campus Events, phases 2–5: requests in the app instead of Notion.
--   * Anyone with the link can ask for a room (public form, through the ce-public
--     Edge Function). They get a private link to follow it; only its hash is kept.
--   * Staff who can see Campus ask from their own login and see "My requests".
--   * Questions both ways on a request (info requests), with alerts.
--   * Team answers (Facilities, Production, Hospitality, Security) and the
--     approval (admins, any time), shown together on the Thursday meeting page.
--   * Planning Center hand-off: approved events not yet in Planning Center are
--     listed; the hourly copy matches them by room, time and name and ticks them.
--   * Reset sign-off after the event (checklist + photos), reviewed by Facilities.
--   * Room and setup fees, blockout weeks, process guides, a personal calendar feed.
--   * Alerts: phone (notifications table → send-push), email and Slack (ce_outbox
--     → ce-notify, which waits until email / Slack are set up).
-- Every write goes through a function below that checks who is asking and every
-- input. Tables stay read-only from the page.

-- ---- helpers --------------------------------------------------------------
create or replace function ce_norm(t text) returns text
language sql immutable as $$
  select trim(regexp_replace(regexp_replace(lower(coalesce(t, '')), '\(\d+\)', ' ', 'g'), '[^a-z0-9]+', ' ', 'g'))
$$;

create or replace function ce_is_admin() returns boolean
language sql stable security definer set search_path = public as $$ select is_team_admin() $$;
revoke execute on function ce_is_admin() from public, anon;
grant execute on function ce_is_admin() to authenticated;

-- ---- new columns ----------------------------------------------------------
alter table ce_events
  add column if not exists requester_member uuid references team_members(id) on delete set null,
  add column if not exists series_id uuid,
  add column if not exists setup_id bigint references ce_setups(id) on delete set null,
  add column if not exists fee numeric,
  add column if not exists notes text,
  add column if not exists pco_instance_id text,
  add column if not exists pco_name text,
  add column if not exists decided_by text,
  add column if not exists decided_at timestamptz,
  add column if not exists decision_note text,
  add column if not exists updated_at timestamptz not null default now();
create index if not exists ce_events_requester on ce_events (requester_member) where requester_member is not null;
create index if not exists ce_events_series on ce_events (series_id) where series_id is not null;

alter table ce_event_contacts add column if not exists contact_phone text;

alter table ce_rooms add column if not exists fee numeric, add column if not exists fee_note text,
  add column if not exists requestable boolean not null default true;
update ce_rooms set requestable = false where kind = 'storage';

alter table ce_config
  add column if not exists slack_channel text,
  add column if not exists pco_member uuid references team_members(id) on delete set null,
  add column if not exists pco_matched_at timestamptz;

-- ---- new tables -----------------------------------------------------------
create table if not exists ce_teams (
  team text primary key check (team in ('facilities', 'production', 'hospitality', 'security')),
  label text not null,
  member_ids uuid[] not null default '{}',
  sort int not null default 0
);
insert into ce_teams (team, label, sort) values
  ('facilities', 'Facilities', 1), ('production', 'Production', 2), ('hospitality', 'Hospitality', 3), ('security', 'Security', 4)
on conflict do nothing;

create table if not exists ce_reviews (
  event_id bigint not null references ce_events(id) on delete cascade,
  team text not null references ce_teams(team),
  answer text check (answer in ('supported', 'dept_handles', 'not_supported')),
  steward text,
  note text,
  by_name text,
  at timestamptz,
  primary key (event_id, team)
);

create table if not exists ce_messages (
  id bigserial primary key,
  event_id bigint not null references ce_events(id) on delete cascade,
  from_team boolean not null,
  author_member uuid references team_members(id) on delete set null,
  author_name text not null,
  body text not null check (length(body) between 1 and 2000),
  kind text not null default 'message' check (kind in ('message', 'question', 'change')),
  created_at timestamptz not null default now()
);
create index if not exists ce_messages_event on ce_messages (event_id, created_at);

create table if not exists ce_log (
  id bigserial primary key,
  event_id bigint not null references ce_events(id) on delete cascade,
  at timestamptz not null default now(),
  who text not null,
  what text not null
);
create index if not exists ce_log_event on ce_log (event_id, at);

create table if not exists ce_blockouts (
  id bigserial primary key,
  campus text not null default 'Fort Worth',
  starts_on date not null,
  ends_on date not null,
  reason text not null check (length(reason) between 1 and 120),
  check (ends_on >= starts_on)
);

create table if not exists ce_resets (
  event_id bigint primary key references ce_events(id) on delete cascade,
  ticks jsonb not null default '[]',
  photos text[] not null default '{}',
  note text,
  by_name text not null,
  at timestamptz not null default now(),
  status text not null default 'submitted' check (status in ('submitted', 'confirmed', 'flagged')),
  review_note text,
  reviewed_by text,
  reviewed_at timestamptz
);

create table if not exists ce_guides (
  id bigserial primary key,
  slug text unique not null check (slug ~ '^[a-z0-9-]{2,60}$'),
  title text not null,
  body_md text not null default '',
  sort int not null default 0,
  updated_at timestamptz not null default now(),
  updated_by text
);

create table if not exists ce_guide_requests (
  id bigserial primary key,
  room_id bigint references ce_rooms(id) on delete set null,
  topic text not null check (length(topic) between 3 and 300),
  by_name text not null,
  by_member uuid references team_members(id) on delete set null,
  at timestamptz not null default now(),
  done boolean not null default false
);

-- The public requester's private link: only its hash is kept, in a table nobody can read.
create table if not exists ce_event_tokens (
  event_id bigint primary key references ce_events(id) on delete cascade,
  token_hash text not null
);
create index if not exists ce_event_tokens_hash on ce_event_tokens (token_hash);

-- Personal calendar feed: only the hash of each person's feed key is kept.
create table if not exists ce_feeds (
  member_id uuid primary key references team_members(id) on delete cascade,
  token_hash text unique not null,
  created_at timestamptz not null default now()
);

-- Email and Slack waiting to go out (ce-notify sends them).
create table if not exists ce_outbox (
  id bigserial primary key,
  kind text not null check (kind in ('email', 'slack')),
  to_email text,
  subject text,
  body text not null,
  event_id bigint references ce_events(id) on delete set null,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  error text
);
create index if not exists ce_outbox_waiting on ce_outbox (id) where sent_at is null;

-- Public form limits (hashed caller key, never the raw address).
create table if not exists ce_rate (
  id bigserial primary key,
  key text not null,
  action text not null,
  at timestamptz not null default now()
);
create index if not exists ce_rate_key on ce_rate (key, action, at);

-- ---- row level security ---------------------------------------------------
alter table ce_teams enable row level security;
alter table ce_reviews enable row level security;
alter table ce_messages enable row level security;
alter table ce_log enable row level security;
alter table ce_blockouts enable row level security;
alter table ce_resets enable row level security;
alter table ce_guides enable row level security;
alter table ce_guide_requests enable row level security;
alter table ce_feeds enable row level security;
alter table ce_event_tokens enable row level security;
alter table ce_outbox enable row level security;
alter table ce_rate enable row level security;

-- Staff who can see Campus see the working tables; requesters see their own
-- requests' messages and log. Feed keys, the outbox and limits: nobody (service role only).
create or replace function ce_mine(p_event bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from ce_events where id = p_event and requester_member = current_member_id() and requester_member is not null)
$$;
revoke execute on function ce_mine(bigint) from public, anon;
grant execute on function ce_mine(bigint) to authenticated;

create policy ce_view on ce_teams for select to authenticated using (ce_can_view());
create policy ce_view on ce_reviews for select to authenticated using (ce_can_view() or ce_mine(event_id));
create policy ce_view on ce_messages for select to authenticated using (ce_can_view() or ce_mine(event_id));
create policy ce_view on ce_log for select to authenticated using (ce_can_view() or ce_mine(event_id));
create policy ce_view on ce_blockouts for select to authenticated using (ce_can_view());
create policy ce_view on ce_resets for select to authenticated using (ce_can_view() or ce_mine(event_id));
create policy ce_view on ce_guides for select to authenticated using (ce_can_view());
create policy ce_view on ce_guide_requests for select to authenticated using (ce_can_view());
-- Requesters see their own events too.
drop policy if exists ce_mine on ce_events;
create policy ce_mine on ce_events for select to authenticated using (requester_member is not null and requester_member = current_member_id());

revoke all on ce_teams, ce_reviews, ce_messages, ce_log, ce_blockouts, ce_resets, ce_guides, ce_guide_requests, ce_feeds, ce_outbox, ce_rate, ce_event_tokens from anon, authenticated;
grant select on ce_teams, ce_reviews, ce_messages, ce_log, ce_blockouts, ce_resets, ce_guides, ce_guide_requests to authenticated;

-- Reset photos: private bucket. Staff read; staff and requesters upload into
-- their own event's folder; the public form uploads through ce-public.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ce-photos', 'ce-photos', false, 3145728, array['image/jpeg'])
on conflict (id) do nothing;
drop policy if exists ce_photos_read on storage.objects;
create policy ce_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'ce-photos' and (ce_can_view() or (split_part(name, '/', 1) ~ '^\d{1,12}$' and ce_mine(split_part(name, '/', 1)::bigint))));
drop policy if exists ce_photos_add on storage.objects;
create policy ce_photos_add on storage.objects for insert to authenticated
  with check (bucket_id = 'ce-photos' and split_part(name, '/', 1) ~ '^\d{1,12}$'
    and (ce_can_view() or ce_mine(split_part(name, '/', 1)::bigint)));

-- ---- alerts ---------------------------------------------------------------
alter table notifications drop constraint if exists notifications_kind_check;
alter table notifications add constraint notifications_kind_check
  check (kind in ('out', 'in', 'low', 'done', 'assigned', 'sunday', 'nudge', 'campus'));

create or replace function ce_site_url() returns text language sql immutable as $$ select 'https://mercy-culture-events.vercel.app' $$;

-- Phone alert to one person (not to whoever did it).
create or replace function ce_alert_person(p_member uuid, p_title text, p_body text, p_event bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_member is null or p_member is not distinct from current_member_id() then return; end if;
  if not exists (select 1 from team_members where id = p_member and active) then return; end if;
  insert into notifications (site, kind, member_id, title, body, link)
  values ('facilities', 'campus', p_member, left(p_title, 140), left(p_body, 300), '#/ceevent/' || p_event);
end $$;

-- Alert for the admins (the bell + their phones).
create or replace function ce_alert_admins(p_title text, p_body text, p_event bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into notifications (site, kind, title, body, link)
  values ('facilities', 'campus', left(p_title, 140), left(p_body, 300), case when p_event is null then '#/cemeeting' else '#/ceevent/' || p_event end);
end $$;

create or replace function ce_alert_team(p_team text, p_title text, p_body text, p_event bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  for v in select unnest(member_ids) from ce_teams where team = p_team loop
    perform ce_alert_person(v, p_title, p_body, p_event);
  end loop;
end $$;

-- Tell the person who asked: a phone alert if they have a login, else an email.
-- Emails never carry the private link (only the requester has it).
create or replace function ce_tell_requester(p_event bigint, p_subject text, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare e ce_events; c ce_event_contacts;
begin
  select * into e from ce_events where id = p_event;
  if e.requester_member is not null then
    perform ce_alert_person(e.requester_member, p_subject, p_body, p_event);
  end if;
  select * into c from ce_event_contacts where event_id = p_event;
  if c.contact_email is not null and c.contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    insert into ce_outbox (kind, to_email, subject, body, event_id)
    values ('email', lower(c.contact_email), left(p_subject, 150),
      p_body || E'\n\n' || e.title || ' · ' || to_char(e.day, 'Dy Mon DD, YYYY') || E'\n\n'
      || case when e.requester_member is not null then 'Open it in the app: ' || ce_site_url() || '/#/ceevent/' || p_event
              else 'To answer or see where it stands, open the private link you saved when you sent the request.' end
      || E'\n\nMercy Culture Facilities', p_event);
  end if;
end $$;

create or replace function ce_slack(p_text text, p_event bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into ce_outbox (kind, body, event_id) values ('slack', left(p_text, 2500), p_event);
end $$;

create or replace function ce_logit(p_event bigint, p_what text, p_who text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into ce_log (event_id, who, what) values (p_event, coalesce(p_who, nullif(my_name(), ''), 'System'), left(p_what, 500));
end $$;

do $$ declare f text; begin
  foreach f in array array['ce_alert_person(uuid,text,text,bigint)', 'ce_alert_admins(text,text,bigint)', 'ce_alert_team(text,text,text,bigint)',
    'ce_tell_requester(bigint,text,text)', 'ce_slack(text,bigint)', 'ce_logit(bigint,text,text)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;

-- Wake ce-notify after new email / Slack rows.
create or replace function ce_outbox_kick() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform net.http_post(url := 'https://cwuzlpgicxymezvghqgn.supabase.co/functions/v1/ce-notify',
    body := '{}'::jsonb, headers := '{"Content-Type": "application/json"}'::jsonb, timeout_milliseconds := 5000);
  return null;
end $$;
drop trigger if exists ce_outbox_kick on ce_outbox;
create trigger ce_outbox_kick after insert on ce_outbox for each statement execute function ce_outbox_kick();

-- ce-notify claims what's waiting (service role only).
create or replace function ce_claim_outbox() returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  with c as (
    update ce_outbox set sent_at = now() where id in (
      select id from ce_outbox where sent_at is null and created_at > now() - interval '3 days' order by id limit 50 for update skip locked)
    returning id, kind, to_email, subject, body)
  select coalesce(jsonb_agg(to_jsonb(c) order by id), '[]') into v from c;
  return jsonb_build_object('items', v,
    'email', (select jsonb_build_object('key', resend_key, 'from', from_address) from email_config where enabled and resend_key is not null limit 1),
    'slack_channel', (select slack_channel from ce_config where id = 1));
end $$;
revoke execute on function ce_claim_outbox() from public, anon, authenticated;

-- Put back what couldn't go out yet (email or Slack not set up), or record an error.
create or replace function ce_outbox_result(p_id bigint, p_error text, p_retry boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  update ce_outbox set sent_at = case when p_retry then null else sent_at end, error = left(p_error, 300) where id = p_id;
end $$;
revoke execute on function ce_outbox_result(bigint, text, boolean) from public, anon, authenticated;

-- ---- conflicts ------------------------------------------------------------
-- What else is in these rooms at that time: campus events, Planning Center, blockouts.
create or replace function ce_conflicts_core(p_rooms bigint[], p_start timestamptz, p_end timestamptz, p_skip uuid default null, p_skip_id bigint default null)
returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x->>'starts_at'), '[]') from (
    select jsonb_build_object('type', 'campus', 'id', e.id, 'title', e.title, 'status', e.status, 'starts_at', coalesce(e.starts_at, e.day::timestamp at time zone 'America/Chicago'),
      'ends_at', coalesce(e.ends_at, (coalesce(e.end_day, e.day) + 1)::timestamp at time zone 'America/Chicago')) x
    from ce_events e
    where e.room_ids && p_rooms and e.status in ('waiting', 'approved', 'approved_changes', 'master')
      and (p_skip is null or e.series_id is distinct from p_skip) and (p_skip_id is null or e.id <> p_skip_id)
      and coalesce(e.starts_at, e.day::timestamp at time zone 'America/Chicago') < p_end
      and coalesce(e.ends_at, (coalesce(e.end_day, e.day) + 1)::timestamp at time zone 'America/Chicago') > p_start
    union all
    select jsonb_build_object('type', 'pco', 'id', min(b.instance_id), 'title', min(b.name), 'status', min(b.approval), 'starts_at', min(b.starts_at), 'ends_at', max(b.ends_at))
    from pco_bookings b join pco_rooms r on r.id = b.resource_id
    where r.room_id = any(p_rooms) and b.starts_at < p_end and b.ends_at > p_start and coalesce(b.approval, 'A') <> 'R'
    group by coalesce(b.instance_id, b.id)
    union all
    select jsonb_build_object('type', 'blockout', 'id', k.id, 'title', k.reason, 'status', 'blockout',
      'starts_at', k.starts_on::timestamp at time zone 'America/Chicago', 'ends_at', (k.ends_on + 1)::timestamp at time zone 'America/Chicago')
    from ce_blockouts k
    where k.starts_on::timestamp at time zone 'America/Chicago' < p_end and (k.ends_on + 1)::timestamp at time zone 'America/Chicago' > p_start
  ) s
$$;
revoke execute on function ce_conflicts_core(bigint[], timestamptz, timestamptz, uuid, bigint) from public, anon, authenticated;

-- For the request form and event pages (staff, or the requester of p_event).
create or replace function ce_conflicts(p_rooms bigint[], p_start timestamptz, p_end timestamptz, p_event bigint default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (ce_can_view() or (p_event is not null and ce_mine(p_event)) or current_member_id() is not null) then raise exception 'Not allowed'; end if;
  if p_end <= p_start or p_end - p_start > interval '14 days' or coalesce(array_length(p_rooms, 1), 0) > 12 then raise exception 'Check the times and rooms'; end if;
  if ce_can_view() then return ce_conflicts_core(p_rooms, p_start, p_end, null, p_event); end if;
  -- Others see that it's taken, not what it is.
  return (select coalesce(jsonb_agg(c || jsonb_build_object('title', case c->>'type' when 'blockout' then c->>'title' else 'Already booked' end, 'id', null)), '[]')
          from jsonb_array_elements(ce_conflicts_core(p_rooms, p_start, p_end, null, p_event)) c);
end $$;
revoke execute on function ce_conflicts(bigint[], timestamptz, timestamptz, bigint) from public, anon;
grant execute on function ce_conflicts(bigint[], timestamptz, timestamptz, bigint) to authenticated;

-- ---- the request ----------------------------------------------------------
-- p: { title, department_id?, department_name?, rooms:[ids], setup_id?, day 'YYYY-MM-DD',
--      start 'HH:MM', end 'HH:MM', setup_time?, attendance (number), open_to_public (bool),
--      support:[facilities|production|hospitality|security], answers:{production,hospitality,security,facilities}?,
--      notes?, repeat: none|weekly|biweekly|monthly, count (1–26),
--      name, email, phone? }
-- Returns { ids:[...], series_id }.
create or replace function ce_submit(p jsonb, p_member uuid, p_token_hash text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_title text := trim(coalesce(p->>'title', ''));
  v_name text := trim(coalesce(p->>'name', ''));
  v_email text := lower(trim(coalesce(p->>'email', '')));
  v_phone text := nullif(trim(coalesce(p->>'phone', '')), '');
  v_notes text := nullif(trim(coalesce(p->>'notes', '')), '');
  v_setup_time text := nullif(trim(coalesce(p->>'setup_time', '')), '');
  v_rooms bigint[];
  v_support text[];
  v_day date; v_start time; v_end time;
  v_repeat text := coalesce(p->>'repeat', 'none');
  v_count int := coalesce((p->>'count')::int, 1);
  v_att int; v_public boolean;
  v_dept ce_departments; v_dept_name text;
  v_setup ce_setups;
  v_series uuid := gen_random_uuid();
  v_answers jsonb := '{}';
  v_fee numeric;
  v_ids bigint[] := '{}';
  v_id bigint; v_d date; i int; t text;
  v_room_names text[];
begin
  -- Check every answer.
  if length(v_title) not between 3 and 120 then raise exception 'Give the event a name (3–120 letters)'; end if;
  if length(v_name) not between 2 and 80 then raise exception 'Add your name'; end if;
  if v_email !~ '^[^@\s]{1,64}@[^@\s]{1,190}\.[a-z]{2,}$' then raise exception 'Add a good email address'; end if;
  if v_phone is not null and v_phone !~ '^[0-9 ()+.\-]{7,25}$' then raise exception 'Check the phone number'; end if;
  if length(coalesce(v_notes, '')) > 2000 then raise exception 'Notes are too long'; end if;
  if length(coalesce(v_setup_time, '')) > 60 then raise exception 'Setup time is too long'; end if;
  if jsonb_typeof(p->'rooms') <> 'array' then raise exception 'Pick a room'; end if;
  select array_agg(distinct (x)::bigint) into v_rooms from jsonb_array_elements_text(p->'rooms') x where x ~ '^\d{1,9}$';
  if coalesce(array_length(v_rooms, 1), 0) not between 1 and 6 then raise exception 'Pick 1 to 6 rooms'; end if;
  if (select count(*) from ce_rooms where id = any(v_rooms) and active and requestable and campus = 'Fort Worth') <> array_length(v_rooms, 1) then
    raise exception 'One of those rooms can''t be booked here'; end if;
  select array_agg(name order by sort, name) into v_room_names from ce_rooms where id = any(v_rooms);
  if coalesce(p->>'day', '') !~ '^\d{4}-\d{2}-\d{2}$' or coalesce(p->>'start', '') !~ '^\d{2}:\d{2}$' or coalesce(p->>'end', '') !~ '^\d{2}:\d{2}$' then
    raise exception 'Pick the day and times'; end if;
  v_day := (p->>'day')::date; v_start := (p->>'start')::time; v_end := (p->>'end')::time;
  if v_day < (now() at time zone 'America/Chicago')::date then raise exception 'That day has passed'; end if;
  if v_day > (now() at time zone 'America/Chicago')::date + 730 then raise exception 'Pick a day within the next two years'; end if;
  if v_end <= v_start then raise exception 'The end time must be after the start time'; end if;
  if v_repeat not in ('none', 'weekly', 'biweekly', 'monthly') then raise exception 'Pick how it repeats'; end if;
  if v_repeat = 'none' then v_count := 1; end if;
  if v_count not between 1 and 26 then raise exception 'Repeat 1 to 26 times'; end if;
  if coalesce(p->>'attendance', '') !~ '^\d{1,5}$' then raise exception 'How many people are coming?'; end if;
  v_att := (p->>'attendance')::int;
  if v_att not between 1 and 20000 then raise exception 'How many people are coming?'; end if;
  v_public := coalesce((p->>'open_to_public')::boolean, false);
  if jsonb_typeof(coalesce(p->'support', '[]')) <> 'array' then raise exception 'Bad support list'; end if;
  select coalesce(array_agg(distinct x), '{}') into v_support from jsonb_array_elements_text(coalesce(p->'support', '[]')) x;
  if not v_support <@ array['facilities', 'production', 'hospitality', 'security'] then raise exception 'Bad support list'; end if;
  foreach t in array array['facilities', 'production', 'hospitality', 'security'] loop
    if length(coalesce(p->'answers'->>t, '')) > 1500 then raise exception 'An answer is too long'; end if;
    if t = any(v_support) and nullif(trim(coalesce(p->'answers'->>t, '')), '') is not null then
      v_answers := v_answers || jsonb_build_object(initcap(t) || ' needs', trim(p->'answers'->>t));
    end if;
  end loop;
  if coalesce(p->>'department_id', '') ~ '^\d{1,9}$' then
    select * into v_dept from ce_departments where id = (p->>'department_id')::bigint;
  end if;
  v_dept_name := coalesce(v_dept.name, nullif(left(trim(coalesce(p->>'department_name', '')), 80), ''));
  if v_dept_name is null then raise exception 'Pick your department'; end if;
  if coalesce(p->>'setup_id', '') ~ '^\d{1,9}$' then
    select * into v_setup from ce_setups where id = (p->>'setup_id')::bigint and room_id = any(v_rooms);
    if v_setup.id is null then raise exception 'That setup isn''t for these rooms'; end if;
  end if;
  v_fee := nullif(coalesce((select sum(fee) from ce_rooms where id = any(v_rooms)), 0) + coalesce(v_setup.fee, 0), 0);

  for i in 0 .. v_count - 1 loop
    v_d := case v_repeat when 'weekly' then v_day + 7 * i when 'biweekly' then v_day + 14 * i when 'monthly' then (v_day + make_interval(months => i))::date else v_day end;
    insert into ce_events (campus, kind, title, status, starts_at, ends_at, day, setup_time, room_ids, room_names, department_id, department_name,
      attendance, open_to_public, request_types, support, details, source, submitted_on, requester_member, series_id, setup_id, fee, notes)
    values ('Fort Worth', 'campus', v_title || case when v_count > 1 then ' (' || (i + 1) || ')' else '' end, 'waiting',
      (v_d + v_start) at time zone 'America/Chicago', (v_d + v_end) at time zone 'America/Chicago', v_d, v_setup_time, v_rooms, v_room_names,
      v_dept.id, v_dept_name, v_att::text, case when v_public then 'Yes' else 'No' end,
      case when v_count > 1 then array['Repeating (' || v_repeat || ')'] else '{}' end,
      array(select initcap(s) from unnest(v_support) s),
      v_answers || case when v_setup.id is not null then jsonb_build_object('Setup', v_setup.name) else '{}' end,
      case when p_member is null then 'app-public' else 'app' end, (now() at time zone 'America/Chicago')::date, p_member,
      v_series, v_setup.id, v_fee, v_notes)
    returning id into v_id;
    v_ids := v_ids || v_id;
    if p_token_hash is not null then insert into ce_event_tokens (event_id, token_hash) values (v_id, p_token_hash); end if;
    insert into ce_event_contacts (event_id, contact_name, contact_email, contact_phone, stakeholder)
    values (v_id, v_name, v_email, v_phone, null);
    insert into ce_reviews (event_id, team) select v_id, s from unnest(v_support) s;
    perform ce_logit(v_id, 'Asked for ' || array_to_string(v_room_names, ', ') || ' on ' || to_char(v_d, 'Mon DD'), v_name);
  end loop;

  perform ce_alert_admins('New campus request: ' || v_title,
    v_name || ' · ' || to_char(v_day, 'Dy Mon DD') || case when v_count > 1 then ' (+' || (v_count - 1) || ' more)' else '' end || ' · ' || array_to_string(v_room_names, ', '), v_ids[1]);
  foreach t in array v_support loop
    perform ce_alert_team(t, 'Campus request needs ' || initcap(t) || ': ' || v_title, to_char(v_day, 'Dy Mon DD') || ' · ' || array_to_string(v_room_names, ', '), v_ids[1]);
  end loop;
  perform ce_slack('New campus request: *' || v_title || '* · ' || to_char(v_day, 'Dy Mon DD') || ' · ' || array_to_string(v_room_names, ', ')
    || ' · ' || v_dept_name || E'\n' || ce_site_url() || '/#/ceevent/' || v_ids[1], v_ids[1]);
  perform ce_tell_requester(v_ids[1], 'We got your campus event request',
    'Thanks, ' || split_part(v_name, ' ', 1) || '. Your request is waiting for approval. Approval reserves the date and room; we''ll tell you when it''s decided.');
  return jsonb_build_object('ids', to_jsonb(v_ids), 'series_id', v_series);
end $$;
revoke execute on function ce_submit(jsonb, uuid, text) from public, anon, authenticated;

-- Signed-in request: the person's own name and email.
create or replace function ce_request(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m team_members;
begin
  select * into m from team_members where id = current_member_id();
  if m.id is null then raise exception 'Sign in first'; end if;
  return ce_submit(p || jsonb_build_object('name', m.name, 'email', m.email), m.id, null);
end $$;
revoke execute on function ce_request(jsonb) from public, anon;
grant execute on function ce_request(jsonb) to authenticated;

-- ---- questions and messages -----------------------------------------------
create or replace function ce_post_core(p_event bigint, p_from_team boolean, p_member uuid, p_name text, p_body text, p_kind text) returns bigint
language plpgsql security definer set search_path = public as $$
declare e ce_events; v_id bigint; t text; v_body text := trim(coalesce(p_body, ''));
begin
  select * into e from ce_events where id = p_event;
  if e.id is null or e.kind <> 'campus' then raise exception 'That request isn''t here'; end if;
  if length(v_body) not between 1 and 2000 then raise exception 'Write a message (up to 2,000 letters)'; end if;
  if p_kind not in ('message', 'question', 'change') then raise exception 'Bad message kind'; end if;
  insert into ce_messages (event_id, from_team, author_member, author_name, body, kind)
  values (p_event, p_from_team, p_member, left(p_name, 80), v_body, p_kind) returning id into v_id;
  if p_kind = 'change' then perform ce_logit(p_event, 'Asked for a change', p_name); end if;
  if p_from_team then
    perform ce_tell_requester(p_event, case p_kind when 'question' then 'Question about your request' else 'Message about your request' end,
      split_part(p_name, ' ', 1) || ' wrote: ' || v_body);
  else
    perform ce_alert_admins(case p_kind when 'change' then 'Change asked for: ' else 'Reply on: ' end || e.title, split_part(p_name, ' ', 1) || ': ' || left(v_body, 200), p_event);
    foreach t in array array(select team from ce_reviews where event_id = p_event) loop
      perform ce_alert_team(t, 'Reply on: ' || e.title, split_part(p_name, ' ', 1) || ': ' || left(v_body, 200), p_event);
    end loop;
  end if;
  update ce_events set updated_at = now() where id = p_event;
  return v_id;
end $$;
revoke execute on function ce_post_core(bigint, boolean, uuid, text, text, text) from public, anon, authenticated;

-- From the app: staff write as the team; the requester writes as the requester.
create or replace function ce_post(p_event bigint, p_body text, p_kind text default 'message') returns bigint
language plpgsql security definer set search_path = public as $$
declare m team_members;
begin
  select * into m from team_members where id = current_member_id();
  if m.id is null then raise exception 'Sign in first'; end if;
  if ce_mine(p_event) then return ce_post_core(p_event, false, m.id, m.name, p_body, case when p_kind = 'change' then 'change' else 'message' end); end if;
  if not ce_can_view() then raise exception 'Not allowed'; end if;
  return ce_post_core(p_event, true, m.id, m.name, p_body, case when p_kind = 'question' then 'question' else 'message' end);
end $$;
revoke execute on function ce_post(bigint, text, text) from public, anon;
grant execute on function ce_post(bigint, text, text) to authenticated;

-- ---- team answers ---------------------------------------------------------
create or replace function ce_review(p_event bigint, p_team text, p_answer text, p_steward text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare e ce_events; v_left int;
begin
  if not (is_team_admin() or exists (select 1 from ce_teams where team = p_team and current_member_id() = any(member_ids))) then
    raise exception 'Only the % team or an admin can answer this', coalesce(p_team, '?'); end if;
  if p_answer is not null and p_answer not in ('supported', 'dept_handles', 'not_supported') then raise exception 'Bad answer'; end if;
  if length(coalesce(p_steward, '')) > 80 or length(coalesce(p_note, '')) > 1000 then raise exception 'Too long'; end if;
  select * into e from ce_events where id = p_event;
  if e.id is null or e.kind <> 'campus' then raise exception 'That request isn''t here'; end if;
  insert into ce_reviews (event_id, team, answer, steward, note, by_name, at)
  values (p_event, p_team, p_answer, nullif(trim(p_steward), ''), nullif(trim(p_note), ''), my_name(), now())
  on conflict (event_id, team) do update set answer = excluded.answer, steward = excluded.steward, note = excluded.note, by_name = excluded.by_name, at = excluded.at;
  perform ce_logit(p_event, initcap(p_team) || ': ' || case p_answer when 'supported' then 'we''ll support it' when 'dept_handles' then 'the department handles it'
    when 'not_supported' then 'can''t support it' else 'answer cleared' end || coalesce(' · steward ' || nullif(trim(p_steward), ''), ''));
  select count(*) into v_left from ce_reviews where event_id = p_event and answer is null;
  if v_left = 0 and e.status = 'waiting' and p_answer is not null then
    perform ce_alert_admins('Ready to decide: ' || e.title, 'Every team has answered', p_event);
  end if;
  update ce_events set updated_at = now() where id = p_event;
end $$;
revoke execute on function ce_review(bigint, text, text, text, text) from public, anon;
grant execute on function ce_review(bigint, text, text, text, text) to authenticated;

-- ---- the decision (admins, any time) ---------------------------------------
create or replace function ce_decide(p_event bigint, p_status text, p_note text, p_whole_series boolean default false) returns int
language plpgsql security definer set search_path = public as $$
declare e ce_events; r record; n int := 0; v_word text;
begin
  if not is_team_admin() then raise exception 'Only an admin can decide'; end if;
  if p_status not in ('waiting', 'approved', 'approved_changes', 'declined', 'cancelled', 'moved', 'date_moved', 'duplicate') then raise exception 'Bad status'; end if;
  if length(coalesce(p_note, '')) > 1000 then raise exception 'Note too long'; end if;
  select * into e from ce_events where id = p_event;
  if e.id is null or e.kind <> 'campus' then raise exception 'That request isn''t here'; end if;
  v_word := case p_status when 'approved' then 'Approved' when 'approved_changes' then 'Approved with changes' when 'declined' then 'Declined'
    when 'cancelled' then 'Cancelled' when 'moved' then 'Moved to another campus' when 'date_moved' then 'Date moved' when 'duplicate' then 'Marked duplicate' else 'Back to waiting' end;
  for r in select id, status from ce_events where id = p_event or (p_whole_series and e.series_id is not null and series_id = e.series_id and day >= e.day) loop
    if r.status = p_status then continue; end if;
    update ce_events set status = p_status, decided_by = my_name(), decided_at = now(), decision_note = nullif(trim(p_note), ''), updated_at = now() where id = r.id;
    perform ce_logit(r.id, v_word || coalesce(': ' || nullif(trim(p_note), ''), ''));
    n := n + 1;
  end loop;
  if n > 0 then
    perform ce_tell_requester(p_event, 'Your campus request: ' || v_word,
      v_word || case when n > 1 then ' (' || n || ' dates)' else '' end || coalesce('. ' || nullif(trim(p_note), ''), '.')
      || case when p_status in ('approved', 'approved_changes') then ' Approval reserves the date and room; staffing isn''t promised unless a team said so.' else '' end);
    perform ce_slack(v_word || ': *' || e.title || '* · ' || to_char(e.day, 'Dy Mon DD') || coalesce(E'\n' || nullif(trim(p_note), ''), ''), p_event);
    if p_status in ('approved', 'approved_changes') then
      perform ce_alert_person((select pco_member from ce_config where id = 1), 'Add to Planning Center: ' || e.title, to_char(e.day, 'Dy Mon DD'), p_event);
    end if;
  end if;
  return n;
end $$;
revoke execute on function ce_decide(bigint, text, text, boolean) from public, anon;
grant execute on function ce_decide(bigint, text, text, boolean) to authenticated;

-- Admin edit of the details. Changing the time or rooms of something already in
-- Planning Center puts it back on the "update Planning Center" list.
create or replace function ce_edit(p_event bigint, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare e ce_events; v_rooms bigint[]; v_day date; v_s timestamptz; v_e timestamptz; v_title text; changed text[] := '{}';
begin
  if not is_team_admin() then raise exception 'Only an admin can change a request'; end if;
  select * into e from ce_events where id = p_event;
  if e.id is null then raise exception 'That event isn''t here'; end if;
  v_title := coalesce(nullif(trim(p->>'title'), ''), e.title);
  if length(v_title) > 120 then raise exception 'Name too long'; end if;
  if p ? 'rooms' then
    select array_agg(distinct (x)::bigint) into v_rooms from jsonb_array_elements_text(p->'rooms') x where x ~ '^\d{1,9}$';
    if coalesce(array_length(v_rooms, 1), 0) = 0 or (select count(*) from ce_rooms where id = any(v_rooms)) <> array_length(v_rooms, 1) then raise exception 'Pick rooms'; end if;
  else v_rooms := e.room_ids; end if;
  if p ? 'day' then
    if p->>'day' !~ '^\d{4}-\d{2}-\d{2}$' or p->>'start' !~ '^\d{2}:\d{2}$' or p->>'end' !~ '^\d{2}:\d{2}$' then raise exception 'Pick the day and times'; end if;
    v_day := (p->>'day')::date;
    v_s := (v_day + (p->>'start')::time) at time zone 'America/Chicago'; v_e := (v_day + (p->>'end')::time) at time zone 'America/Chicago';
    if v_e <= v_s then raise exception 'The end time must be after the start time'; end if;
  else v_day := e.day; v_s := e.starts_at; v_e := e.ends_at; end if;
  if v_title <> e.title then changed := changed || 'name'; end if;
  if v_rooms is distinct from e.room_ids then changed := changed || 'rooms'; end if;
  if v_s is distinct from e.starts_at or v_e is distinct from e.ends_at or v_day <> e.day then changed := changed || 'time'; end if;
  if array_length(changed, 1) is null then return; end if;
  update ce_events set title = v_title, room_ids = v_rooms, room_names = array(select name from ce_rooms where id = any(v_rooms) order by sort, name),
    day = v_day, end_day = null, starts_at = v_s, ends_at = v_e, all_day = false, updated_at = now(),
    pco_entered = case when pco_entered and ('time' = any(changed) or 'rooms' = any(changed)) then false else pco_entered end,
    pco_instance_id = case when 'time' = any(changed) or 'rooms' = any(changed) then null else pco_instance_id end
  where id = p_event;
  perform ce_logit(p_event, 'Changed the ' || array_to_string(changed, ', '));
  perform ce_tell_requester(p_event, 'Your campus request was changed', 'Facilities changed the ' || array_to_string(changed, ', ') || ' of your request. Now: '
    || to_char(v_s at time zone 'America/Chicago', 'Dy Mon DD, HH12:MI AM') || '–' || to_char(v_e at time zone 'America/Chicago', 'HH12:MI AM')
    || ' in ' || array_to_string(array(select name from ce_rooms where id = any(v_rooms)), ', ') || '.');
end $$;
revoke execute on function ce_edit(bigint, jsonb) from public, anon;
grant execute on function ce_edit(bigint, jsonb) to authenticated;

-- The requester cancels their own (signed in); the public link uses ce_cancel_core.
create or replace function ce_cancel_core(p_event bigint, p_who text, p_whole_series boolean) returns int
language plpgsql security definer set search_path = public as $$
declare e ce_events; n int;
begin
  select * into e from ce_events where id = p_event;
  if e.id is null or e.status not in ('waiting', 'approved', 'approved_changes') then raise exception 'This can''t be cancelled'; end if;
  with u as (update ce_events set status = 'cancelled', decided_by = p_who, decided_at = now(), decision_note = 'Cancelled by the requester', updated_at = now()
    where (id = p_event or (p_whole_series and e.series_id is not null and series_id = e.series_id and day >= e.day))
      and status in ('waiting', 'approved', 'approved_changes') returning id)
  select count(*) into n from u;
  perform ce_logit(p_event, 'Cancelled by the requester' || case when n > 1 then ' (' || n || ' dates)' else '' end, p_who);
  perform ce_alert_admins('Cancelled: ' || e.title, p_who || ' cancelled ' || to_char(e.day, 'Dy Mon DD') || case when n > 1 then ' and later dates' else '' end, p_event);
  return n;
end $$;
revoke execute on function ce_cancel_core(bigint, text, boolean) from public, anon, authenticated;

create or replace function ce_cancel_mine(p_event bigint, p_whole_series boolean default false) returns int
language plpgsql security definer set search_path = public as $$
begin
  if not ce_mine(p_event) then raise exception 'Only the person who asked can cancel it here'; end if;
  return ce_cancel_core(p_event, my_name(), p_whole_series);
end $$;
revoke execute on function ce_cancel_mine(bigint, boolean) from public, anon;
grant execute on function ce_cancel_mine(bigint, boolean) to authenticated;

-- ---- Planning Center hand-off ---------------------------------------------
create or replace function ce_mark_pco(p_event bigint, p_done boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (is_team_admin() or current_member_id() = (select pco_member from ce_config where id = 1)) then raise exception 'Not allowed'; end if;
  update ce_events set pco_entered = p_done, updated_at = now() where id = p_event and kind = 'campus';
  perform ce_logit(p_event, case when p_done then 'Marked entered in Planning Center' else 'Marked as needing Planning Center' end);
end $$;
revoke execute on function ce_mark_pco(bigint, boolean) from public, anon;
grant execute on function ce_mark_pco(bigint, boolean) to authenticated;

-- After each Planning Center copy: approved campus events that aren't marked
-- entered yet are matched to a booking in the same room, overlapping in time,
-- with the same name (or one name inside the other). A match ticks it.
create or replace function ce_match_pco() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in
    select distinct on (e.id) e.id, b.instance_id, b.name
    from ce_events e
    join pco_rooms pr on pr.room_id = any(e.room_ids)
    join pco_bookings b on b.resource_id = pr.id
    where e.kind = 'campus' and e.status in ('approved', 'approved_changes') and e.pco_entered is not true
      and e.day >= (now() at time zone 'America/Chicago')::date - 30 and e.starts_at is not null
      and b.starts_at < coalesce(e.ends_at, e.starts_at + interval '2 hours') and b.ends_at > e.starts_at
      and ce_norm(b.name) <> '' and (ce_norm(b.name) = ce_norm(e.title) or position(ce_norm(b.name) in ce_norm(e.title)) > 0 or position(ce_norm(e.title) in ce_norm(b.name)) > 0)
    order by e.id, abs(extract(epoch from b.starts_at - e.starts_at))
  loop
    update ce_events set pco_entered = true, pco_instance_id = r.instance_id, pco_name = r.name, updated_at = now() where id = r.id;
    perform ce_logit(r.id, 'Found in Planning Center as “' || r.name || '”', 'Planning Center');
    n := n + 1;
  end loop;
  update ce_config set pco_matched_at = now() where id = 1;
  return n;
end $$;
revoke execute on function ce_match_pco() from public, anon, authenticated;

-- ---- reset sign-off ---------------------------------------------------------
create or replace function ce_reset_core(p_event bigint, p_who text, p_ticks jsonb, p_photos text[], p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare e ce_events; p text;
begin
  select * into e from ce_events where id = p_event;
  if e.id is null or e.status not in ('approved', 'approved_changes') then raise exception 'Only approved events have a reset'; end if;
  if e.day > (now() at time zone 'America/Chicago')::date then raise exception 'Sign off the reset after the event'; end if;
  if jsonb_typeof(coalesce(p_ticks, '[]')) <> 'array' or jsonb_array_length(coalesce(p_ticks, '[]')) > 200 then raise exception 'Bad checklist'; end if;
  if coalesce(array_length(p_photos, 1), 0) > 6 then raise exception 'Up to 6 photos'; end if;
  foreach p in array coalesce(p_photos, '{}') loop
    if p !~ ('^' || p_event || '/[0-9a-z-]{6,60}\.jpg$') then raise exception 'Bad photo'; end if;
  end loop;
  if length(coalesce(p_note, '')) > 1000 then raise exception 'Note too long'; end if;
  insert into ce_resets (event_id, ticks, photos, note, by_name, at, status)
  values (p_event, coalesce(p_ticks, '[]'), coalesce(p_photos, '{}'), nullif(trim(p_note), ''), left(p_who, 80), now(), 'submitted')
  on conflict (event_id) do update set ticks = excluded.ticks, photos = excluded.photos, note = excluded.note, by_name = excluded.by_name, at = now(),
    status = 'submitted', review_note = null, reviewed_by = null, reviewed_at = null;
  perform ce_logit(p_event, 'Signed off the room reset', p_who);
  perform ce_alert_team('facilities', 'Reset signed off: ' || e.title, p_who || ' · check the room', p_event);
  perform ce_alert_admins('Reset signed off: ' || e.title, p_who || ' · check the room', p_event);
end $$;
revoke execute on function ce_reset_core(bigint, text, jsonb, text[], text) from public, anon, authenticated;

create or replace function ce_reset(p_event bigint, p_ticks jsonb, p_photos text[], p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (ce_mine(p_event) or ce_can_view()) then raise exception 'Not allowed'; end if;
  perform ce_reset_core(p_event, my_name(), p_ticks, p_photos, p_note);
end $$;
revoke execute on function ce_reset(bigint, jsonb, text[], text) from public, anon;
grant execute on function ce_reset(bigint, jsonb, text[], text) to authenticated;

create or replace function ce_reset_review(p_event bigint, p_status text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare e ce_events;
begin
  if not (is_team_admin() or exists (select 1 from ce_teams where team = 'facilities' and current_member_id() = any(member_ids))) then raise exception 'Only Facilities can check a reset'; end if;
  if p_status not in ('confirmed', 'flagged') then raise exception 'Bad status'; end if;
  if length(coalesce(p_note, '')) > 1000 then raise exception 'Note too long'; end if;
  if p_status = 'flagged' and nullif(trim(p_note), '') is null then raise exception 'Say what was wrong'; end if;
  update ce_resets set status = p_status, review_note = nullif(trim(p_note), ''), reviewed_by = my_name(), reviewed_at = now() where event_id = p_event;
  if not found then raise exception 'No reset to check yet'; end if;
  select * into e from ce_events where id = p_event;
  perform ce_logit(p_event, case p_status when 'confirmed' then 'Facilities confirmed the room reset' else 'Facilities flagged the room reset: ' || trim(p_note) end);
  if p_status = 'flagged' then
    perform ce_tell_requester(p_event, 'The room reset needs another look', 'Facilities checked the room after your event: ' || trim(p_note));
  end if;
end $$;
revoke execute on function ce_reset_review(bigint, text, text) from public, anon;
grant execute on function ce_reset_review(bigint, text, text) to authenticated;

-- Daily: remind requesters to sign off yesterday's rooms.
create or replace function ce_daily() returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select e.id from ce_events e left join ce_resets s on s.event_id = e.id
    where e.kind = 'campus' and e.status in ('approved', 'approved_changes') and s.event_id is null
      and e.day = (now() at time zone 'America/Chicago')::date - 1 and e.source in ('app', 'app-public')
  loop
    perform ce_tell_requester(r.id, 'Sign off the room reset', 'Thanks for using the room. Please tick the reset checklist and add a photo or two so Facilities knows it''s Sunday Ready.');
  end loop;
  delete from ce_rate where at < now() - interval '2 days';
  delete from ce_outbox where created_at < now() - interval '60 days';
end $$;
revoke execute on function ce_daily() from public, anon, authenticated;
select cron.unschedule('ce-daily') where exists (select 1 from cron.job where jobname = 'ce-daily');
select cron.schedule('ce-daily', '7 15 * * *', 'select ce_daily()');   -- 9:07 AM Central

-- ---- settings (admins) ----------------------------------------------------
create or replace function ce_set_team(p_team text, p_members uuid[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_team_admin() then raise exception 'Admins only'; end if;
  if coalesce(array_length(p_members, 1), 0) > 30 then raise exception 'Too many people'; end if;
  if exists (select 1 from unnest(coalesce(p_members, '{}')) m where not exists (select 1 from team_members where id = m and active)) then raise exception 'Unknown person'; end if;
  update ce_teams set member_ids = coalesce(p_members, '{}') where team = p_team;
  if not found then raise exception 'Unknown team'; end if;
end $$;

create or replace function ce_set_config(p_slack text, p_pco_member uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_team_admin() then raise exception 'Admins only'; end if;
  if p_slack is not null and p_slack <> '' and p_slack !~ '^[CG][A-Z0-9]{6,15}$' then raise exception 'Use the Slack channel ID (starts with C)'; end if;
  if p_pco_member is not null and not exists (select 1 from team_members where id = p_pco_member and active) then raise exception 'Unknown person'; end if;
  update ce_config set slack_channel = nullif(p_slack, ''), pco_member = p_pco_member where id = 1;
end $$;

create or replace function ce_blockout(p_id bigint, p_start date, p_end date, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_team_admin() then raise exception 'Admins only'; end if;
  if p_start is null then delete from ce_blockouts where id = p_id; return; end if;
  if p_end < p_start or p_end - p_start > 62 then raise exception 'Check the dates'; end if;
  if length(trim(coalesce(p_reason, ''))) not between 1 and 120 then raise exception 'Say why'; end if;
  if p_id is null then insert into ce_blockouts (starts_on, ends_on, reason) values (p_start, p_end, trim(p_reason));
  else update ce_blockouts set starts_on = p_start, ends_on = p_end, reason = trim(p_reason) where id = p_id; end if;
end $$;

create or replace function ce_set_fee(p_kind text, p_id bigint, p_fee numeric, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_team_admin() then raise exception 'Admins only'; end if;
  if p_fee is not null and (p_fee < 0 or p_fee > 100000) then raise exception 'Check the fee'; end if;
  if length(coalesce(p_note, '')) > 200 then raise exception 'Note too long'; end if;
  if p_kind = 'room' then update ce_rooms set fee = p_fee, fee_note = nullif(trim(p_note), '') where id = p_id;
  elsif p_kind = 'setup' then update ce_setups set fee = p_fee where id = p_id;
  else raise exception 'Bad kind'; end if;
end $$;

create or replace function ce_save_guide(p_kind text, p_id bigint, p_title text, p_body text) returns bigint
language plpgsql security definer set search_path = public as $$
declare v bigint;
begin
  if not is_team_admin() then raise exception 'Admins only'; end if;
  if length(coalesce(p_body, '')) > 60000 then raise exception 'Guide is too long'; end if;
  if p_kind = 'room' then
    update ce_rooms set guide_md = nullif(p_body, ''), verified_on = (now() at time zone 'America/Chicago')::date where id = p_id returning id into v;
  elsif p_kind = 'guide' then
    if length(trim(coalesce(p_title, ''))) not between 2 and 100 then raise exception 'Give it a title'; end if;
    if p_id is null then
      insert into ce_guides (slug, title, body_md, sort, updated_by)
      values (left(trim(both '-' from regexp_replace(lower(p_title), '[^a-z0-9]+', '-', 'g')), 50) || '-' || substr(md5(random()::text), 1, 4), trim(p_title), coalesce(p_body, ''),
        (select coalesce(max(sort), 0) + 1 from ce_guides), my_name()) returning id into v;
    else
      update ce_guides set title = trim(p_title), body_md = coalesce(p_body, ''), updated_at = now(), updated_by = my_name() where id = p_id returning id into v;
    end if;
  else raise exception 'Bad kind'; end if;
  return v;
end $$;

create or replace function ce_ask_guide(p_room bigint, p_topic text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if current_member_id() is null then raise exception 'Sign in first'; end if;
  if length(trim(coalesce(p_topic, ''))) not between 3 and 300 then raise exception 'Say what guide you need'; end if;
  if (select count(*) from ce_guide_requests where by_member = current_member_id() and at > now() - interval '1 day') >= 10 then raise exception 'That''s plenty for today'; end if;
  insert into ce_guide_requests (room_id, topic, by_name, by_member) values (p_room, trim(p_topic), my_name(), current_member_id());
  perform ce_alert_admins('Guide asked for', my_name() || ': ' || left(trim(p_topic), 200), null);
end $$;

create or replace function ce_guide_done(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_team_admin() then raise exception 'Admins only'; end if;
  update ce_guide_requests set done = true where id = p_id;
end $$;

-- Personal calendar feed key: shown once, only its hash is kept.
create or replace function ce_feed_key() returns text
language plpgsql security definer set search_path = public as $$
declare v_key text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  if not ce_can_view() then raise exception 'Not allowed'; end if;
  insert into ce_feeds (member_id, token_hash) values (current_member_id(), encode(extensions.digest(v_key, 'sha256'), 'hex'))
  on conflict (member_id) do update set token_hash = excluded.token_hash, created_at = now();
  return v_key;
end $$;

create or replace function ce_feed_off() returns void
language plpgsql security definer set search_path = public as $$
begin delete from ce_feeds where member_id = current_member_id(); end $$;

create or replace function ce_has_feed() returns boolean
language sql stable security definer set search_path = public as $$ select exists (select 1 from ce_feeds where member_id = current_member_id()) $$;

do $$ declare f text; begin
  foreach f in array array['ce_set_team(text,uuid[])', 'ce_set_config(text,uuid)', 'ce_blockout(bigint,date,date,text)', 'ce_set_fee(text,bigint,numeric,text)',
    'ce_save_guide(text,bigint,text,text)', 'ce_ask_guide(bigint,text)', 'ce_guide_done(bigint)', 'ce_feed_key()', 'ce_feed_off()', 'ce_has_feed()'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- People for the settings pickers (names only).
create or replace function ce_people() returns table (id uuid, name text)
language sql stable security definer set search_path = public as $$
  select id, name from team_members where active and is_team_admin() and role <> 'kiosk' order by name
$$;
revoke execute on function ce_people() from public, anon;
grant execute on function ce_people() to authenticated;

-- ---- tighten (from the security check) ---------------------------------------
revoke execute on function ce_outbox_kick() from public, anon, authenticated;
alter function ce_norm(text) set search_path = public;
alter function ce_site_url() set search_path = public;
