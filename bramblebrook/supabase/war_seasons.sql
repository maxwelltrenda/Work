-- War seasons (Jarldoms' 8-week ladder): every raid won in a village war scores its points for you in the season.
-- When a season ends, everyone who won a raid is paid in War Spoils and Blood Apples by their place, and the next
-- season starts on the Monday. No pg_cron here, so a season settles the first time anyone looks at the war screen.
create table if not exists public.war_seasons (
  id serial primary key,
  n text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  settled boolean not null default false
);
create table if not exists public.war_season_results (
  season_id int not null references public.war_seasons (id),
  user_id uuid not null,
  place int not null,
  points bigint not null default 0,
  wins int not null default 0,
  spoils int not null default 0,
  apples int not null default 0,
  primary key (season_id, user_id)
);
alter table public.war_seasons enable row level security;
alter table public.war_season_results enable row level security;

-- what each place pays
create or replace function public.war_season_prize(p_place int, out spoils int, out apples int)
language sql immutable set search_path = '' as $$
  select case when p_place <= 3 then 1000 when p_place <= 10 then 500 when p_place <= 100 then 100 else 10 end,
         case when p_place <= 3 then 5 when p_place <= 10 then 3 when p_place <= 100 then 1 else 0 end;
$$;

create or replace function public.war_season_settle(p_season int) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.war_seasons; r record; pr record;
begin
  select * into s from public.war_seasons where id = p_season for update;
  if not found or s.settled or s.ends_at > now() then return; end if;
  for r in select x.user_id, x.pts, x.wins, rank() over (order by x.pts desc) as place from (
             select h.user_id, sum(h.points) as pts, count(*) as wins from public.war_hits h
             where h.won and h.at >= s.starts_at and h.at < s.ends_at group by h.user_id) x loop
    select * into pr from public.war_season_prize(r.place::int);
    perform public.war_give(r.user_id, pr.spoils, pr.apples);
    insert into public.war_season_results (season_id, user_id, place, points, wins, spoils, apples)
      values (s.id, r.user_id, r.place, r.pts, r.wins, pr.spoils, pr.apples) on conflict do nothing;
    insert into public.notifications (user_id, kind, icon, body, link)
      values (r.user_id, 'war', '🏆', format('%s is over. You placed %s with %s points: +%s War Spoils%s.', s.n, r.place, r.pts, pr.spoils,
        case when pr.apples > 0 then format(' and %s Blood Apples', pr.apples) else '' end), jsonb_build_object('to', 'war'));
  end loop;
  update public.war_seasons set settled = true where id = s.id;
end $$;

-- the season on now: settles any that ran out, and starts the next one on the Monday
create or replace function public.war_season_now() returns public.war_seasons
language plpgsql security definer set search_path = '' as $$
declare s public.war_seasons; n int; st timestamptz;
        names text[] := array['the Season of Ash', 'the Season of Thorns', 'the Season of the Wolf', 'the Season of Red Rain',
                              'the Season of Iron', 'the Season of the Long Night', 'the Season of Crows', 'the Season of the Burning Fells'];
begin
  for s in select * from public.war_seasons where not settled and ends_at <= now() order by id loop
    perform public.war_season_settle(s.id);
  end loop;
  select * into s from public.war_seasons where starts_at <= now() and ends_at > now() order by id desc limit 1;
  if found then return s; end if;
  perform pg_advisory_xact_lock(hashtext('war_season_now'));
  select * into s from public.war_seasons where starts_at <= now() and ends_at > now() order by id desc limit 1;
  if found then return s; end if;
  select count(*) into n from public.war_seasons;
  st := date_trunc('week', now());
  insert into public.war_seasons (n, starts_at, ends_at) values (names[1 + n % array_length(names, 1)], st, st + interval '8 weeks') returning * into s;
  return s;
end $$;

-- the ladder: players by points from raids won this season, villages by wars won
create or replace function public.war_season() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); s public.war_seasons; top jsonb; mine jsonb; vtop jsonb; lastr jsonb;
begin
  if me is null then raise exception 'Sign in first'; end if;
  s := public.war_season_now();
  with st as (select h.user_id, sum(h.points) as pts, count(*) as wins from public.war_hits h
              where h.won and h.at >= s.starts_at and h.at < s.ends_at group by h.user_id),
       rk as (select st.*, rank() over (order by pts desc) as place from st)
  select coalesce(jsonb_agg(jsonb_build_object('name', public.player_name(rk.user_id), 'me', rk.user_id = me, 'points', rk.pts, 'wins', rk.wins, 'place', rk.place)
           order by rk.place) filter (where rk.place <= 20), '[]'::jsonb),
         (select jsonb_build_object('place', r2.place, 'points', r2.pts, 'wins', r2.wins, 'of', (select count(*) from rk)) from rk r2 where r2.user_id = me)
    into top, mine from rk;
  select coalesce(jsonb_agg(q.x order by (q.x->>'wins')::int desc), '[]'::jsonb) into vtop from (
    select jsonb_build_object('name', v.name, 'crest', v.crest, 'wins', count(*)) as x
    from public.village_wars w join public.villages v on v.id = case when w.winner = 'attacker' then w.attacker else w.defender end
    where w.status = 'done' and w.winner in ('attacker', 'defender') and w.done_at >= s.starts_at and w.done_at < s.ends_at
    group by v.id, v.name, v.crest order by count(*) desc limit 10) q;
  select to_jsonb(r) || jsonb_build_object('season', ws.n) into lastr
    from public.war_season_results r join public.war_seasons ws on ws.id = r.season_id where r.user_id = me order by r.season_id desc limit 1;
  return jsonb_build_object('season', jsonb_build_object('id', s.id, 'n', s.n, 'starts_at', s.starts_at, 'ends_at', s.ends_at),
    'now', now(), 'top', top, 'mine', mine, 'villages', vtop, 'last', lastr,
    'prizes', jsonb_build_array(jsonb_build_object('upto', 3, 'spoils', 1000, 'apples', 5), jsonb_build_object('upto', 10, 'spoils', 500, 'apples', 3),
      jsonb_build_object('upto', 100, 'spoils', 100, 'apples', 1), jsonb_build_object('upto', null, 'spoils', 10, 'apples', 0)));
end $$;

do $do$
declare src text;
begin
  select pg_get_functiondef('public.svc_act(uuid, text, jsonb)'::regprocedure) into src;
  if position('war_season' in src) = 0 then
    src := replace(src, '    when ''war_status'' then r := public.war_status();', '    when ''war_status'' then r := public.war_status();
    when ''war_season'' then r := public.war_season();');
    if position('war_season' in src) = 0 then raise exception 'svc_act did not take the season patch'; end if;
    execute src;
  end if;
end $do$;

revoke all on function public.war_season_prize(int), public.war_season_settle(int), public.war_season_now() from public, anon, authenticated;
revoke all on function public.war_season() from public, anon;
grant execute on function public.war_season() to authenticated;
