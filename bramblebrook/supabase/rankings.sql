-- Rankings: the strongest armies, the richest farms and the mightiest villages, across everyone.
-- Read straight from the server's own farms (farms.state is the server's replay, so the numbers are its own).
-- Army power is shown rounded to three figures and never split into attack, defence, spying and watch: finding
-- out what another farm's army is made of is what scouting is for (supabase/army.sql, farm_raids.sql).
-- rankings(p_kind): 'army', 'farm' or 'village'. The top 50, and where you stand.

create or replace function public.rank_round(p numeric) returns numeric
language sql immutable set search_path = '' as $$
  select case when p is null or p <= 0 then 0 when p < 1000 then round(p) else round(p, -(floor(log(p))::int - 2)) end;
$$;

create or replace function public.rankings(p_kind text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); top jsonb; mine jsonb; myv uuid;
begin
  if me is null then raise exception 'Sign in first'; end if;
  if p_kind = 'army' then
    with st as (select f.user_id, (a.atk + a.def + a.spy + a.watch) as v
                from public.farms f cross join lateral public.army_pow(f.user_id) a
                where f.state ? 'army' and jsonb_typeof(f.state->'army'->'pow') = 'object'),
         rk as (select st.*, rank() over (order by v desc) as place from st where v > 0)
    select coalesce(jsonb_agg(jsonb_build_object('id', rk.user_id, 'name', public.player_name(rk.user_id), 'me', rk.user_id = me,
             'v', public.rank_round(rk.v), 'place', rk.place) order by rk.place) filter (where rk.place <= 50), '[]'::jsonb),
           (select jsonb_build_object('place', r2.place, 'v', public.rank_round(r2.v), 'of', (select count(*) from rk)) from rk r2 where r2.user_id = me)
      into top, mine from rk;
  elsif p_kind = 'farm' then
    with rk as (select f.user_id, f.value as v, rank() over (order by f.value desc) as place
                from public.farms f where f.value > 0 and f.state->>'name' is not null)
    select coalesce(jsonb_agg(jsonb_build_object('id', rk.user_id, 'name', public.player_name(rk.user_id), 'me', rk.user_id = me,
             'v', public.rank_round(rk.v), 'place', rk.place) order by rk.place) filter (where rk.place <= 50), '[]'::jsonb),
           (select jsonb_build_object('place', r2.place, 'v', public.rank_round(r2.v), 'of', (select count(*) from rk)) from rk r2 where r2.user_id = me)
      into top, mine from rk;
  elsif p_kind = 'village' then
    select m.village_id into myv from public.village_members m where m.user_id = me;
    with st as (select v.id, v.name, v.crest, count(m.user_id) as members,
                       coalesce(sum((select a.atk + a.def + a.spy + a.watch from public.army_pow(m.user_id) a)), 0) as v
                from public.villages v join public.village_members m on m.village_id = v.id group by v.id),
         rk as (select st.*, rank() over (order by v desc, members desc) as place from st)
    select coalesce(jsonb_agg(jsonb_build_object('id', rk.id, 'name', rk.name, 'crest', rk.crest, 'members', rk.members, 'me', rk.id = myv,
             'v', public.rank_round(rk.v), 'place', rk.place) order by rk.place) filter (where rk.place <= 50), '[]'::jsonb),
           (select jsonb_build_object('place', r2.place, 'v', public.rank_round(r2.v), 'of', (select count(*) from rk)) from rk r2 where r2.id = myv)
      into top, mine from rk;
  else
    raise exception 'Unknown ranking.';
  end if;
  return jsonb_build_object('kind', p_kind, 'top', top, 'mine', mine, 'at', now());
end $$;

-- the Claude connector plays it too
do $do$
declare src text;
begin
  select pg_get_functiondef('public.svc_act(uuid, text, jsonb)'::regprocedure) into src;
  if position('public.rankings(' in src) = 0 then
    src := replace(src, '    when ''war_status'' then r := public.war_status();', '    when ''war_status'' then r := public.war_status();
    when ''rankings'' then r := public.rankings(p_args->>''p_kind'');');
    if position('public.rankings(' in src) = 0 then raise exception 'svc_act did not take the rankings patch'; end if;
    execute src;
  end if;
end $do$;

revoke all on function public.rankings(text) from public, anon;
grant execute on function public.rankings(text) to authenticated;
