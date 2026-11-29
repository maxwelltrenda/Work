-- Weekend event leaderboards (src/js/87-events.js). The engine keeps state.event = {key, score, ...} on the farm, and
-- the server's copy of the farm is its own replay, so the score is the server's own. Keys are the event's own:
-- wk-<day number of its Friday> for a weekend, bm-<year> for the Blood Moon week. When an event is over (a day of
-- slack for time zones), the first look at any board pays it out: War Spoils and Blood Apples by place.
create table if not exists public.event_results (
  key text not null,
  user_id uuid not null,
  place int not null,
  score int not null,
  spoils int not null default 0,
  apples int not null default 0,
  at timestamptz not null default now(),
  primary key (key, user_id)
);
create table if not exists public.event_settled (key text primary key, at timestamptz not null default now());
alter table public.event_results enable row level security;
alter table public.event_settled enable row level security;

create or replace function public.event_key_ended(p_key text) returns boolean
language sql stable set search_path = '' as $$
  select case
    when p_key ~ '^wk-[0-9]{1,6}$' then now() > to_timestamp(((substring(p_key from 4))::bigint + 5) * 86400)
    when p_key ~ '^bm-[0-9]{4}$' then now() > make_timestamptz((substring(p_key from 4))::int, 11, 2, 0, 0, 0, 'UTC')
    else false end;
$$;

create or replace function public.event_prize(p_place int, p_blood boolean, out spoils int, out apples int)
language sql immutable set search_path = '' as $$
  select (case when p_place <= 3 then 300 when p_place <= 10 then 150 when p_place <= 50 then 50 else 10 end) * case when p_blood then 2 else 1 end,
         (case when p_place <= 3 then 5 when p_place <= 10 then 3 when p_place <= 50 then 1 else 0 end) * case when p_blood then 2 else 1 end;
$$;

create or replace function public.event_settle(p_key text) returns void
language plpgsql security definer set search_path = '' as $$
declare r record; pr record; blood boolean := p_key like 'bm-%';
begin
  if not public.event_key_ended(p_key) then return; end if;
  perform pg_advisory_xact_lock(hashtext('event_settle:' || p_key));
  if exists (select 1 from public.event_settled where key = p_key) then return; end if;
  for r in select x.user_id, x.score, rank() over (order by x.score desc) as place from (
             select f.user_id, floor((f.state->'event'->>'score')::numeric)::int as score from public.farms f
             where f.state->'event'->>'key' = p_key and jsonb_typeof(f.state->'event'->'score') = 'number' and (f.state->'event'->>'score')::numeric >= 100) x loop
    select * into pr from public.event_prize(r.place::int, blood);
    perform public.war_give(r.user_id, pr.spoils, pr.apples);
    insert into public.event_results (key, user_id, place, score, spoils, apples) values (p_key, r.user_id, r.place, r.score, pr.spoils, pr.apples) on conflict do nothing;
    insert into public.notifications (user_id, kind, icon, body, link)
      values (r.user_id, 'event', '🏆', format('The %s is over. You placed %s with %s points: +%s War Spoils%s.',
        case when blood then 'Blood Moon' else 'weekend event' end, r.place, r.score, pr.spoils,
        case when pr.apples > 0 then format(' and %s Blood Apples', pr.apples) else '' end), jsonb_build_object('to', 'home'));
  end loop;
  insert into public.event_settled (key) values (p_key) on conflict do nothing;
end $$;

create or replace function public.event_board(p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); k record; top jsonb; mine jsonb; lastr jsonb; blood boolean := p_key like 'bm-%';
begin
  if me is null then raise exception 'Sign in first'; end if;
  if p_key !~ '^(wk-[0-9]{1,6}|bm-[0-9]{4})$' then raise exception 'Unknown event.'; end if;
  -- pay out any event that's over and hasn't been
  for k in select distinct f.state->'event'->>'key' as key from public.farms f
           where f.state->'event'->>'key' is not null and not exists (select 1 from public.event_settled s where s.key = f.state->'event'->>'key') loop
    if k.key ~ '^(wk-[0-9]{1,6}|bm-[0-9]{4})$' and public.event_key_ended(k.key) then perform public.event_settle(k.key); end if;
  end loop;
  with st as (select f.user_id, floor((f.state->'event'->>'score')::numeric)::int as score from public.farms f
              where f.state->'event'->>'key' = p_key and jsonb_typeof(f.state->'event'->'score') = 'number' and (f.state->'event'->>'score')::numeric > 0),
       rk as (select st.*, rank() over (order by score desc) as place from st)
  select coalesce(jsonb_agg(jsonb_build_object('name', public.player_name(rk.user_id), 'me', rk.user_id = me, 'score', rk.score, 'place', rk.place) order by rk.place)
           filter (where rk.place <= 20), '[]'::jsonb),
         (select jsonb_build_object('place', r2.place, 'score', r2.score, 'of', (select count(*) from rk)) from rk r2 where r2.user_id = me)
    into top, mine from rk;
  select to_jsonb(r) into lastr from public.event_results r where r.user_id = me order by r.at desc limit 1;
  return jsonb_build_object('key', p_key, 'top', top, 'mine', mine, 'last', lastr,
    'prizes', jsonb_build_array(
      jsonb_build_object('upto', 3, 'spoils', (public.event_prize(1, blood)).spoils, 'apples', (public.event_prize(1, blood)).apples),
      jsonb_build_object('upto', 10, 'spoils', (public.event_prize(4, blood)).spoils, 'apples', (public.event_prize(4, blood)).apples),
      jsonb_build_object('upto', 50, 'spoils', (public.event_prize(11, blood)).spoils, 'apples', (public.event_prize(11, blood)).apples),
      jsonb_build_object('upto', null, 'spoils', (public.event_prize(51, blood)).spoils, 'apples', 0)));
end $$;

do $do$
declare src text;
begin
  select pg_get_functiondef('public.svc_act(uuid, text, jsonb)'::regprocedure) into src;
  if position('event_board' in src) = 0 then
    src := replace(src, '    when ''war_status'' then r := public.war_status();', '    when ''war_status'' then r := public.war_status();
    when ''event_board'' then r := public.event_board(p_args->>''p_key'');');
    if position('event_board' in src) = 0 then raise exception 'svc_act did not take the event patch'; end if;
    execute src;
  end if;
end $do$;

revoke all on function public.event_key_ended(text), public.event_prize(int, boolean), public.event_settle(text) from public, anon, authenticated;
revoke all on function public.event_board(text) from public, anon;
grant execute on function public.event_board(text) to authenticated;
