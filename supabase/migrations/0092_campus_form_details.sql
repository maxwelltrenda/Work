-- Campus request form: every question from the old Notion form, plus clearer booking clashes.
-- p.extra = {
--   type: [Event|Meeting/Recording|Setup/Rehearsal|Funeral/Wedding], stakeholder: yes|no, stakeholder_name, pco_link,
--   fac:  { tables: yes|no, round, rect, skinny, bistro, cloths: yes|no, chairs: yes|no, chair_count, place, pics },
--   prod: { items: [...], runs: team|us, files },
--   hosp: { what: coffee|food|both|self, serve: yes|no, kitchens: [main|coffee], main_trained: [...], coffee_trained: yes|no },
--   sec:  { ep: yes|no, speaker, cover: [{ at 'YYYY-MM-DDTHH:MM', pickup, dropoff }] (up to 3), medical: yes|no } }
-- The answers for each team are written as plain lines into details "<Team> needs", so the queues and the event page show them.

-- One short checked answer, or null.
create or replace function ce_one(v text, allowed text[], what text) returns text
language plpgsql immutable set search_path = public as $$
begin
  if nullif(v, '') is null then return null; end if;
  if not v = any(allowed) then raise exception 'Check the answer for %', what; end if;
  return v;
end $$;

-- A list of checked answers.
create or replace function ce_many(j jsonb, allowed text[], what text) returns text[]
language plpgsql immutable set search_path = public as $$
declare out text[];
begin
  if j is null or jsonb_typeof(j) = 'null' then return '{}'; end if;
  if jsonb_typeof(j) <> 'array' or jsonb_array_length(j) > 20 then raise exception 'Check the answer for %', what; end if;
  select coalesce(array_agg(distinct x), '{}') into out from jsonb_array_elements_text(j) x;
  if not out <@ allowed then raise exception 'Check the answer for %', what; end if;
  -- keep the order of the allowed list
  return array(select a from unnest(allowed) with ordinality u(a, n) where a = any(out) order by n);
end $$;

-- A whole number 0..max.
create or replace function ce_num(v text, max int, what text) returns int
language plpgsql immutable set search_path = public as $$
begin
  if nullif(v, '') is null then return 0; end if;
  if v !~ '^\d{1,5}$' or v::int > max then raise exception 'Check the number for %', what; end if;
  return v::int;
end $$;

-- Short text, trimmed, or null.
create or replace function ce_txt(v text, max int, what text) returns text
language plpgsql immutable set search_path = public as $$
begin
  v := nullif(trim(coalesce(v, '')), '');
  if length(v) > max then raise exception '% is too long', what; end if;
  return v;
end $$;

-- A web link, or null.
create or replace function ce_link(v text, what text) returns text
language plpgsql immutable set search_path = public as $$
begin
  v := nullif(trim(coalesce(v, '')), '');
  if v is null then return null; end if;
  if length(v) > 400 or v !~ '^https?://[^\s<>"]{3,}$' then raise exception 'Check the link for %', what; end if;
  return v;
end $$;

-- The lines for one team from p.extra.
create or replace function ce_team_lines(t text, x jsonb) returns text[]
language plpgsql immutable set search_path = public as $$
declare
  o jsonb := coalesce(x->(case t when 'facilities' then 'fac' when 'production' then 'prod' when 'hospitality' then 'hosp' else 'sec' end), '{}');
  l text[] := '{}';
  v text; n int; a text[]; c jsonb; i int := 0; tbl text[] := '{}';
  locs text[] := array['Pastor''s Green Room', 'South Hall', 'East Awning', 'West Awning', 'Will contact day of'];
begin
  if jsonb_typeof(o) <> 'object' then raise exception 'Check the % answers', t; end if;
  if t = 'facilities' then
    v := ce_one(o->>'tables', array['yes', 'no'], 'tables');
    if v = 'yes' then
      n := ce_num(o->>'round', 28, '6ft round tables'); if n > 0 then tbl := tbl || (n || ' × 6ft round'); end if;
      n := ce_num(o->>'rect', 20, '6ft rectangle tables'); if n > 0 then tbl := tbl || (n || ' × 6ft rectangle'); end if;
      n := ce_num(o->>'skinny', 40, '6ft skinny tables'); if n > 0 then tbl := tbl || (n || ' × 6ft skinny'); end if;
      n := ce_num(o->>'bistro', 8, 'bistro tables'); if n > 0 then tbl := tbl || (n || ' × bistro'); end if;
      l := l || ('Tables: ' || coalesce(nullif(array_to_string(tbl, ', '), ''), 'yes (how many not given)'));
      if ce_one(o->>'cloths', array['yes', 'no'], 'tablecloths') = 'yes' then l := l || 'Tablecloths: yes'::text; end if;
    elsif v = 'no' then l := l || 'Tables: none'::text;
    end if;
    v := ce_one(o->>'chairs', array['yes', 'no'], 'chairs');
    if v = 'yes' then
      n := ce_num(o->>'chair_count', 500, 'chairs');
      l := l || ('More chairs: ' || case when n > 0 then n::text else 'yes (how many not given)' end);
    elsif v = 'no' then l := l || 'More chairs: no, what''s in the room is fine'::text;
    end if;
    v := ce_txt(o->>'place', 1000, 'Where tables and chairs go'); if v is not null then l := l || ('Placement: ' || v); end if;
    v := ce_link(o->>'pics', 'the setup picture'); if v is not null then l := l || ('Setup picture: ' || v); end if;
  elsif t = 'production' then
    a := ce_many(o->'items', array['TV screen (one slide, not LED)', 'Video playback', 'LED screen', 'Live streaming', 'Microphones for speakers',
      'Podiums', 'Speaker chairs', 'Spotify or music', 'Tracking'], 'production');
    if cardinality(a) > 0 then l := l || ('Needs: ' || array_to_string(a, ', ')); end if;
    v := ce_one(o->>'runs', array['team', 'us'], 'who runs production');
    if v is not null then l := l || ('Runs it: ' || case v when 'team' then 'asking the Production team' else 'our own trained people' end); end if;
    v := ce_link(o->>'files', 'production files'); if v is not null then l := l || ('Files: ' || v); end if;
  elsif t = 'hospitality' then
    v := ce_one(o->>'what', array['coffee', 'food', 'both', 'self'], 'hospitality');
    if v is not null then l := l || ('Wants: ' || case v when 'coffee' then 'coffee and water' when 'food' then 'food (culinary)' when 'both' then 'coffee, water and food' else 'nothing, we''re doing it ourselves' end); end if;
    v := ce_one(o->>'serve', array['yes', 'no'], 'serve team'); if v is not null then l := l || ('Has serve team to help: ' || v); end if;
    a := ce_many(o->'kitchens', array['main', 'coffee'], 'kitchens');
    if cardinality(a) > 0 then l := l || ('Using: ' || array_to_string(array(select case k when 'main' then 'Main kitchen' else 'Coffee kitchen' end from unnest(a) k), ', ')); end if;
    a := ce_many(o->'main_trained', array['Oven', 'Stovetop', 'Griddle', 'None'], 'main kitchen training');
    if cardinality(a) > 0 then l := l || ('Trained on (main kitchen): ' || array_to_string(a, ', ')); end if;
    v := ce_one(o->>'coffee_trained', array['yes', 'no'], 'coffee maker training'); if v is not null then l := l || ('Trained on coffee makers by Hospitality: ' || v); end if;
  else
    v := ce_one(o->>'ep', array['yes', 'no'], 'executive protection');
    if v = 'yes' then
      l := l || ('Executive protection: yes' || coalesce(' — ' || ce_txt(o->>'speaker', 120, 'The speaker''s name'), ''));
      c := coalesce(o->'cover', '[]');
      if jsonb_typeof(c) <> 'array' or jsonb_array_length(c) > 3 then raise exception 'Up to 3 coverage times'; end if;
      for c in select * from jsonb_array_elements(coalesce(o->'cover', '[]')) loop
        i := i + 1;
        if jsonb_typeof(c) <> 'object' then raise exception 'Check coverage time %', i; end if;
        v := nullif(c->>'at', '');
        if v is not null and v !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$' then raise exception 'Check coverage time %', i; end if;
        if v is null and nullif(c->>'pickup', '') is null and nullif(c->>'dropoff', '') is null then continue; end if;
        l := l || ('Cover ' || i || ': ' || coalesce(to_char(v::timestamp, 'Dy Mon DD, FMHH12:MI AM'), 'time not given')
          || coalesce(', pick up at ' || ce_one(c->>'pickup', locs, 'pickup'), '') || coalesce(', drop off at ' || ce_one(c->>'dropoff', locs, 'drop-off'), ''));
      end loop;
    elsif v = 'no' then l := l || 'Executive protection: no'::text;
    end if;
    v := ce_one(o->>'medical', array['yes', 'no'], 'medical team'); if v is not null then l := l || ('Medical team: ' || v); end if;
  end if;
  return l;
end $$;
revoke execute on function ce_one(text, text[], text), ce_many(jsonb, text[], text), ce_num(text, int, text), ce_txt(text, int, text),
  ce_link(text, text), ce_team_lines(text, jsonb) from public, anon, authenticated;

create or replace function ce_submit(p jsonb, p_member uuid, p_token_hash text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_title text := trim(coalesce(p->>'title', ''));
  v_name text := trim(coalesce(p->>'name', ''));
  v_email text := lower(trim(coalesce(p->>'email', '')));
  v_phone text := nullif(trim(coalesce(p->>'phone', '')), '');
  v_notes text := nullif(trim(coalesce(p->>'notes', '')), '');
  v_setup_time text := nullif(trim(coalesce(p->>'setup_time', '')), '');
  v_x jsonb := coalesce(p->'extra', '{}');
  v_types text[]; v_stake text; v_stake_name text; v_pco text;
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
  v_id bigint; v_d date; i int; t text; v_lines text[]; v_free text;
  v_room_names text[];
begin
  -- Check every answer.
  if length(v_title) not between 3 and 120 then raise exception 'Give the event a name (3–120 letters)'; end if;
  if length(v_name) not between 2 and 80 then raise exception 'Add your name'; end if;
  if v_email !~ '^[^@\s]{1,64}@[^@\s]{1,190}\.[a-z]{2,}$' then raise exception 'Add a good email address'; end if;
  if v_phone is not null and v_phone !~ '^[0-9 ()+.\-]{7,25}$' then raise exception 'Check the phone number'; end if;
  if length(coalesce(v_notes, '')) > 2000 then raise exception 'Notes are too long'; end if;
  if length(coalesce(v_setup_time, '')) > 60 then raise exception 'Setup time is too long'; end if;
  if jsonb_typeof(v_x) <> 'object' then raise exception 'Fill in the form'; end if;
  v_types := ce_many(v_x->'type', array['Event', 'Meeting/Recording', 'Setup/Rehearsal', 'Funeral/Wedding'], 'type of request');
  if cardinality(v_types) = 0 then raise exception 'Pick the type of request'; end if;
  v_stake := ce_one(v_x->>'stakeholder', array['yes', 'no'], 'stakeholder');
  if v_stake is null then raise exception 'Say if you are the stakeholder'; end if;
  v_stake_name := case when v_stake = 'yes' then v_name else ce_txt(v_x->>'stakeholder_name', 80, 'The stakeholder''s name') end;
  if v_stake_name is null or length(v_stake_name) < 2 then raise exception 'Who is the stakeholder?'; end if;
  v_pco := ce_link(v_x->>'pco_link', 'Planning Center');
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
    if t = any(v_support) then
      v_lines := ce_team_lines(t, v_x);
      v_free := nullif(trim(coalesce(p->'answers'->>t, '')), '');
      if cardinality(v_lines) > 0 or v_free is not null then
        v_answers := v_answers || jsonb_build_object(initcap(t) || ' needs',
          array_to_string(v_lines || case when v_free is null then '{}'::text[] else array[case when cardinality(v_lines) > 0 then 'Notes: ' else '' end || v_free] end, E'\n'));
      end if;
    end if;
  end loop;
  if v_pco is not null then v_answers := v_answers || jsonb_build_object('Planning Center Services Link', v_pco); end if;
  if coalesce(p->>'department_id', '') ~ '^\d{1,9}$' then
    select * into v_dept from ce_departments where id = (p->>'department_id')::bigint;
  end if;
  v_dept_name := coalesce(v_dept.name, nullif(left(trim(coalesce(p->>'department_name', '')), 80), ''));
  if v_dept_name is null then raise exception 'Pick your department'; end if;
  if coalesce(p->>'setup_id', '') ~ '^\d{1,9}$' then
    select * into v_setup from ce_setups where id = (p->>'setup_id')::bigint and room_id = any(v_rooms);
    if v_setup.id is null then raise exception 'That setup isn''t for these rooms'; end if;
  end if;
  -- Already asked? Same name, same start and a shared room, still open: don't make a second copy.
  select e.id, e.status into v_id, t from ce_events e
   where e.kind = 'campus' and ce_norm(e.title) = ce_norm(v_title)
     and e.starts_at = (v_day + v_start) at time zone 'America/Chicago'
     and e.room_ids && v_rooms and e.status in ('waiting', 'approved', 'approved_changes')
   limit 1;
  if v_id is not null then
    raise exception 'Already sent: this event on % is % already. No need to send it again.', to_char(v_day, 'Dy Mon DD'),
      case t when 'waiting' then 'waiting for approval' else 'approved' end;
  end if;
  v_id := null; t := null;
  v_fee := nullif(coalesce((select sum(fee) from ce_rooms where id = any(v_rooms)), 0) + coalesce(v_setup.fee, 0), 0);

  for i in 0 .. v_count - 1 loop
    v_d := case v_repeat when 'weekly' then v_day + 7 * i when 'biweekly' then v_day + 14 * i when 'monthly' then (v_day + make_interval(months => i))::date else v_day end;
    insert into ce_events (campus, kind, title, status, starts_at, ends_at, day, setup_time, room_ids, room_names, department_id, department_name,
      attendance, open_to_public, request_types, support, details, source, submitted_on, requester_member, series_id, setup_id, fee, notes)
    values ('Fort Worth', 'campus', v_title || case when v_count > 1 then ' (' || (i + 1) || ')' else '' end, 'waiting',
      (v_d + v_start) at time zone 'America/Chicago', (v_d + v_end) at time zone 'America/Chicago', v_d, v_setup_time, v_rooms, v_room_names,
      v_dept.id, v_dept_name, v_att::text, case when v_public then 'Yes' else 'No' end,
      v_types || case when v_count > 1 then array['Repeating (' || v_repeat || ')'] else '{}' end,
      array(select initcap(s) from unnest(v_support) s),
      v_answers || case when v_setup.id is not null then jsonb_build_object('Setup', v_setup.name) else '{}' end,
      case when p_member is null then 'app-public' else 'app' end, (now() at time zone 'America/Chicago')::date, p_member,
      v_series, v_setup.id, v_fee, v_notes)
    returning id into v_id;
    v_ids := v_ids || v_id;
    if p_token_hash is not null then insert into ce_event_tokens (event_id, token_hash) values (v_id, p_token_hash); end if;
    insert into ce_event_contacts (event_id, contact_name, contact_email, contact_phone, stakeholder)
    values (v_id, v_name, v_email, v_phone, v_stake_name);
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

-- Clashes now say which of your rooms they're in.
create or replace function ce_conflicts_core(p_rooms bigint[], p_start timestamptz, p_end timestamptz, p_skip uuid default null, p_skip_id bigint default null)
returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x->>'starts_at'), '[]') from (
    select jsonb_build_object('type', 'campus', 'id', e.id, 'title', e.title, 'status', e.status, 'starts_at', coalesce(e.starts_at, e.day::timestamp at time zone 'America/Chicago'),
      'ends_at', coalesce(e.ends_at, (coalesce(e.end_day, e.day) + 1)::timestamp at time zone 'America/Chicago'),
      'rooms', (select coalesce(jsonb_agg(r.name order by r.sort, r.name), '[]') from ce_rooms r where r.id = any(e.room_ids) and r.id = any(p_rooms))) x
    from ce_events e
    where e.room_ids && p_rooms and e.status in ('waiting', 'approved', 'approved_changes', 'master')
      and (p_skip is null or e.series_id is distinct from p_skip) and (p_skip_id is null or e.id <> p_skip_id)
      and coalesce(e.starts_at, e.day::timestamp at time zone 'America/Chicago') < p_end
      and coalesce(e.ends_at, (coalesce(e.end_day, e.day) + 1)::timestamp at time zone 'America/Chicago') > p_start
    union all
    select jsonb_build_object('type', 'pco', 'id', min(b.instance_id), 'title', min(b.name), 'status', min(b.approval), 'starts_at', min(b.starts_at), 'ends_at', max(b.ends_at),
      'rooms', (select coalesce(jsonb_agg(distinct cr.name), '[]') from ce_rooms cr where cr.id = any(array_agg(r.room_id))))
    from pco_bookings b join pco_rooms r on r.id = b.resource_id
    where r.room_id = any(p_rooms) and b.starts_at < p_end and b.ends_at > p_start and coalesce(b.approval, 'A') <> 'R'
    group by coalesce(b.instance_id, b.id)
    union all
    select jsonb_build_object('type', 'blockout', 'id', k.id, 'title', k.reason, 'status', 'blockout',
      'starts_at', k.starts_on::timestamp at time zone 'America/Chicago', 'ends_at', (k.ends_on + 1)::timestamp at time zone 'America/Chicago', 'rooms', '[]'::jsonb)
    from ce_blockouts k
    where k.starts_on::timestamp at time zone 'America/Chicago' < p_end and (k.ends_on + 1)::timestamp at time zone 'America/Chicago' > p_start
  ) s
$$;
revoke execute on function ce_conflicts_core(bigint[], timestamptz, timestamptz, uuid, bigint) from public, anon, authenticated;

-- Anyone filling in the form sees what is booked (name, time, room), never who booked it.
create or replace function ce_conflicts(p_rooms bigint[], p_start timestamptz, p_end timestamptz, p_event bigint default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (ce_can_view() or (p_event is not null and ce_mine(p_event)) or current_member_id() is not null) then raise exception 'Not allowed'; end if;
  if p_end <= p_start or p_end - p_start > interval '14 days' or coalesce(array_length(p_rooms, 1), 0) > 12 then raise exception 'Check the times and rooms'; end if;
  if ce_can_view() then return ce_conflicts_core(p_rooms, p_start, p_end, null, p_event); end if;
  return (select coalesce(jsonb_agg(c || jsonb_build_object('id', null)), '[]') from jsonb_array_elements(ce_conflicts_core(p_rooms, p_start, p_end, null, p_event)) c);
end $$;
revoke execute on function ce_conflicts(bigint[], timestamptz, timestamptz, bigint) from public, anon;
grant execute on function ce_conflicts(bigint[], timestamptz, timestamptz, bigint) to authenticated;
