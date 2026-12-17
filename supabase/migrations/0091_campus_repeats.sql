-- Stop repeat campus requests, and let admins mark one as a repeat.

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

-- Mark a waiting request as a repeat of another one (admins). Quiet: the requester already has the first one.
create or replace function ce_mark_duplicate(p_event bigint, p_of bigint) returns void
language plpgsql security definer set search_path = public as $$
declare e ce_events; o ce_events;
begin
  if not is_team_admin() then raise exception 'Only admins can do that'; end if;
  select * into e from ce_events where id = p_event and kind = 'campus';
  select * into o from ce_events where id = p_of and kind = 'campus';
  if e.id is null or o.id is null or e.id = o.id then raise exception 'Request not found'; end if;
  if e.status <> 'waiting' then raise exception 'Only a waiting request can be marked as a repeat'; end if;
  if o.status not in ('waiting', 'approved', 'approved_changes') then raise exception 'The other request is closed'; end if;
  update ce_events set status = 'duplicate', decision_note = 'Repeat of request #' || o.id || '.', updated_at = now() where id = e.id;
  perform ce_logit(e.id, 'Marked as a repeat of #' || o.id, my_name());
end $$;
revoke execute on function ce_mark_duplicate(bigint, bigint) from public, anon;
grant execute on function ce_mark_duplicate(bigint, bigint) to authenticated;
