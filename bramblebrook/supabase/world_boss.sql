-- The Blood Moon's world boss (src/js/88-worldboss.js): once a year, 25 to 31 October (UTC), the Herald of the Red
-- Moon walks and every player fights it together. One shared health bar, sized to how many players were about in the
-- last two weeks. Each strike spends a courage (the village boss's bar) and hits as hard as a village-boss strike
-- (level, class, gear, farmhands, army), capped at 500. Each strike pays a few coins as a grant. When the week ends
-- (or the Herald falls), everyone who struck 5 times gets War Spoils and Blood Apples, more if the world won; the top
-- 10 by damage also get the title "Moonbreaker (year)", sent as a grant the farm wears ({_title}).
create table if not exists public.world_boss (
  id serial primary key,
  key text not null unique,
  n text not null,
  hp bigint not null,
  max_hp bigint not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'active' check (status in ('active', 'won', 'lost')),
  settled boolean not null default false
);
create table if not exists public.world_boss_hits (
  boss_id int not null references public.world_boss (id),
  user_id uuid not null,
  hits int not null default 0,
  damage bigint not null default 0,
  last_at timestamptz not null default now(),
  primary key (boss_id, user_id)
);
alter table public.world_boss enable row level security;
alter table public.world_boss_hits enable row level security;

create or replace function public.ordinal_text(n int) returns text
language sql immutable set search_path = '' as $$
  select n || case when n % 100 between 11 and 13 then 'th' when n % 10 = 1 then 'st' when n % 10 = 2 then 'nd' when n % 10 = 3 then 'rd' else 'th' end $$;

create or replace function public.world_boss_settle(p_boss int) returns void
language plpgsql security definer set search_path = '' as $$
declare b public.world_boss; r record; i int := 0; yr text;
begin
  select * into b from public.world_boss where id = p_boss for update;
  if not found or b.settled or (b.status = 'active' and b.ends_at > now()) then return; end if;
  if b.status = 'active' then update public.world_boss set status = 'lost' where id = b.id; b.status := 'lost'; end if;
  yr := substring(b.key from 4);
  for r in select h.user_id, h.damage, h.hits from public.world_boss_hits h where h.boss_id = b.id and h.hits >= 5 order by h.damage desc loop
    i := i + 1;
    perform public.war_give(r.user_id, 50 + case when b.status = 'won' then 100 else 0 end + case when i <= 10 then 300 else 0 end,
      2 + case when i <= 10 then 5 else 0 end);
    if i <= 10 then
      insert into public.farm_grants (user_id, kind, coins, xp, ref, items) values (r.user_id, 'worldtitle', 0, 0, b.key, jsonb_build_object('_title', 'Moonbreaker (' || yr || ')'));
    end if;
    insert into public.notifications (user_id, kind, icon, body, link)
      values (r.user_id, 'event', '🌕', format('%s The Herald took %s damage from you%s.',
        case when b.status = 'won' then 'The valley brought down the Herald of the Red Moon!' else 'The Blood Moon has set and the Herald walked away.' end,
        r.damage, case when i <= 10 then format(': %s of everyone, and the title Moonbreaker (%s) is yours', public.ordinal_text(i), yr) else '' end), jsonb_build_object('to', 'home'));
  end loop;
  update public.world_boss set settled = true where id = b.id;
end $$;


-- the Herald this week, waking him on the first look; settles any that are over
create or replace function public.world_boss_now() returns public.world_boss
language plpgsql security definer set search_path = '' as $$
declare b public.world_boss; y int := extract(year from now() at time zone 'UTC')::int; st timestamptz; en timestamptz; active int;
begin
  for b in select * from public.world_boss where not settled and (status <> 'active' or ends_at <= now()) loop
    perform public.world_boss_settle(b.id);
  end loop;
  st := make_timestamptz(y, 10, 25, 0, 0, 0, 'UTC'); en := make_timestamptz(y, 11, 1, 0, 0, 0, 'UTC');
  if now() < st or now() >= en then return null; end if;
  select * into b from public.world_boss where key = 'bm-' || y;
  if found then return b; end if;
  perform pg_advisory_xact_lock(hashtext('world_boss_now'));
  select * into b from public.world_boss where key = 'bm-' || y;
  if found then return b; end if;
  select count(*) into active from public.farms where updated_at > now() - interval '14 days';
  insert into public.world_boss (key, n, hp, max_hp, starts_at, ends_at)
    values ('bm-' || y, 'Herald of the Red Moon', 60000 * greatest(3, active), 60000 * greatest(3, active), st, en) returning * into b;
  return b;
end $$;

create or replace function public.world_boss_status() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); b public.world_boss; top jsonb; mine jsonb; lastb public.world_boss;
begin
  if me is null then raise exception 'Sign in first'; end if;
  b := public.world_boss_now();
  if b.id is null then
    select * into lastb from public.world_boss order by id desc limit 1;
    return jsonb_build_object('active', false, 'last', case when lastb.id is null then null else jsonb_build_object('key', lastb.key, 'status', lastb.status,
      'mine', (select jsonb_build_object('damage', h.damage, 'hits', h.hits) from public.world_boss_hits h where h.boss_id = lastb.id and h.user_id = me)) end,
      'courage', public.raid_courage(me));
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('name', public.player_name(x.user_id), 'me', x.user_id = me, 'damage', x.damage, 'place', x.place) order by x.place), '[]'::jsonb) into top
    from (select h.user_id, h.damage, rank() over (order by h.damage desc) as place from public.world_boss_hits h where h.boss_id = b.id) x where x.place <= 10;
  select jsonb_build_object('damage', x.damage, 'hits', x.hits, 'place', x.place, 'of', x.n) into mine
    from (select h.user_id, h.damage, h.hits, rank() over (order by h.damage desc) as place, count(*) over () as n from public.world_boss_hits h where h.boss_id = b.id) x where x.user_id = me;
  return jsonb_build_object('active', b.status = 'active', 'boss', jsonb_build_object('key', b.key, 'n', b.n, 'hp', b.hp, 'max_hp', b.max_hp, 'ends_at', b.ends_at, 'status', b.status),
    'top', top, 'mine', mine, 'now', now(), 'courage', public.raid_courage(me), 'courage_max', 12 + (select a.shrine from public.army_pow(me) a), 'courage_secs', 300,
    'fighters', (select count(*) from public.world_boss_hits h where h.boss_id = b.id));
end $$;

create or replace function public.world_boss_hit() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); b public.world_boss; e numeric; f record; bonus numeric; am numeric; dmg int; mult numeric; coins bigint; gid bigint; won boolean := false;
begin
  if me is null then raise exception 'Sign in first'; end if;
  b := public.world_boss_now();
  if b.id is null then raise exception 'The Herald only walks under the Blood Moon, 25 to 31 October.'; end if;
  select * into b from public.world_boss where id = b.id for update;
  if b.status <> 'active' then raise exception 'The Herald has already fallen.'; end if;
  insert into public.raid_energy (user_id) values (me) on conflict (user_id) do nothing;
  perform 1 from public.raid_energy where user_id = me for update;
  e := public.raid_courage(me);
  if e < 1 then raise exception 'Out of courage. It refills over the hour, or eat a Blood Apple.'; end if;
  update public.raid_energy set energy = e - 1, at = now() where user_id = me;
  select * into f from public.raid_fighter(me);
  bonus := public.farmhand_bonus(me) + greatest(public.raid_gear_bonus(me, 'might'), public.raid_gear_bonus(me, 'magic'));
  am := 1 + 0.5 * (public.army_mult((select a.atk from public.army_pow(me) a)) - 1);
  dmg := least(500, round((25 + 3 * (greatest(1, f.lvl) - 1)) * 1.25 * (0.9 + random() * 0.2) * (1 + bonus) * am))::int;
  dmg := least(dmg, b.hp)::int;
  update public.world_boss set hp = hp - dmg where id = b.id returning hp into b.hp;
  if b.hp <= 0 then update public.world_boss set status = 'won' where id = b.id; won := true; end if;
  insert into public.world_boss_hits (boss_id, user_id, hits, damage, last_at) values (b.id, me, 1, dmg, now())
    on conflict (boss_id, user_id) do update set hits = public.world_boss_hits.hits + 1, damage = public.world_boss_hits.damage + dmg, last_at = now();
  select greatest(1, power(greatest(0, coalesce(fm.value, 0))::numeric / 20000, 0.8)) into mult from public.farms fm where fm.user_id = me;
  coins := round(15 * coalesce(mult, 1));
  insert into public.farm_grants (user_id, kind, coins, xp, ref, items) values (me, 'worldboss', coins, 5, b.key, '{}'::jsonb) returning id into gid;
  if won then
    perform public.notify_village(v.village_id, null, 'event', '🌕', 'The Herald of the Red Moon has fallen! Rewards come when the Blood Moon sets.', jsonb_build_object('to', 'home'))
      from (select distinct m.village_id from public.village_members m join public.world_boss_hits h on h.user_id = m.user_id and h.boss_id = b.id) v;
  end if;
  return public.world_boss_status() || jsonb_build_object('hit', jsonb_build_object('dmg', dmg, 'coins', coins, 'grant', gid, 'xp', 5, 'won', won));
end $$;

do $do$
declare src text;
begin
  select pg_get_functiondef('public.svc_act(uuid, text, jsonb)'::regprocedure) into src;
  if position('world_boss' in src) = 0 then
    src := replace(src, '    when ''war_status'' then r := public.war_status();', '    when ''war_status'' then r := public.war_status();
    when ''world_boss_status'' then r := public.world_boss_status();
    when ''world_boss_hit'' then r := public.world_boss_hit();');
    if position('world_boss' in src) = 0 then raise exception 'svc_act did not take the world boss patch'; end if;
    execute src;
  end if;
end $do$;

revoke all on function public.world_boss_settle(int), public.world_boss_now(), public.ordinal_text(int) from public, anon, authenticated;
revoke all on function public.world_boss_status(), public.world_boss_hit() from public, anon;
grant execute on function public.world_boss_status(), public.world_boss_hit() to authenticated;
