-- Farm raids (Jarldoms' and Kingdoms at War's attack, steal and scout), outside village wars.
--   attack: your Attack (level base x gear and farmhands, plus your army) against their Defence. Loud: they're told who.
--           A win carries off 8 to 15% of the coins they hold past their strongbox.
--   steal:  your Spying against their Watch. Quiet: a thief who gets away is never named; one who's caught is.
--           A win takes 3 to 8%.
--   scout:  Spying against Watch (25% to 95%). Shows what they hold, their army and your odds; a caught scout is named.
-- Protections: only farms with an army raid or get raided (claiming land is choosing to); a farm's first 3 days are
-- safe; neighbours can't raid each other; an army more than 4 times theirs can't touch them; the same farm once an
-- hour (scouting every 10 minutes); a farm raided successfully 3 times in a day is on guard; a strongbox of a tenth
-- of the farm's worth (at least 1,000) is never taken; one hit carries off at most 50,000 plus 5% of your farm's worth.
-- Coins move as grants: coins for the raider, and for the farm hit an items entry {_lost: n} that its next save takes
-- off (never below 0; farm_grants.coins can't go negative).
-- Raids and scouts use the same bars as village wars.
create table if not exists public.farm_raids (
  id bigserial primary key,
  attacker uuid not null,
  defender uuid not null,
  kind text not null check (kind in ('attack', 'steal', 'scout')),
  won boolean not null,
  coins bigint not null default 0,
  at timestamptz not null default now()
);
create index if not exists farm_raids_defender_at on public.farm_raids (defender, at desc);
create index if not exists farm_raids_attacker_at on public.farm_raids (attacker, at desc);
alter table public.farm_raids enable row level security;

-- a farm as the server holds it: coins (less any raid losses it hasn't saved yet), worth, age, army, fighter
create or replace function public.farm_raid_info(p_user uuid, out ok boolean, out coins bigint, out value bigint, out days numeric,
  out power numeric, out lvl int, out bonus numeric, out name text)
language plpgsql stable security definer set search_path = '' as $$
declare st jsonb; val bigint; a record; r record;
begin
  select fm.state, fm.value into st, val from public.farms fm where fm.user_id = p_user;
  ok := st is not null and jsonb_typeof(st->'army') = 'object';
  coins := case when jsonb_typeof(st->'coins') = 'number' then floor((st->>'coins')::numeric)::bigint else 0 end
    - coalesce((select sum((g.items->>'_lost')::numeric) from public.farm_grants g where g.user_id = p_user and g.applied_at is null and jsonb_typeof(g.items->'_lost') = 'number'), 0)::bigint;
  coins := greatest(0, coins);
  value := coalesce(val, 0);
  days := case when jsonb_typeof(st->'created') = 'number' then (extract(epoch from now()) * 1000 - (st->>'created')::numeric) / 86400000 else 0 end;
  select * into a from public.army_pow(p_user);
  power := a.atk + a.def + a.spy + a.watch;
  select * into r from public.war_attack(p_user);
  lvl := r.lvl; bonus := r.bonus;
  name := public.player_name(p_user);
end $$;

-- why a raid can't happen, or null
create or replace function public.farm_raid_block(p_me uuid, p_t uuid, p_kind text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare m record; t record; mv uuid; tv uuid; last_at timestamptz; gap interval; n int;
begin
  if p_t = p_me then return 'That''s your own farm.'; end if;
  select * into m from public.farm_raid_info(p_me);
  if not m.ok then return 'Claim your first land in the Army first. Only farms with an army raid, or get raided.'; end if;
  select * into t from public.farm_raid_info(p_t);
  if not t.ok then return 'They have no army, so their farm is off limits.'; end if;
  select village_id into mv from public.village_members where user_id = p_me;
  select village_id into tv from public.village_members where user_id = p_t;
  if mv is not null and mv = tv then return 'They''re your neighbour.'; end if;
  if t.days < 3 then return 'Their farm is under 3 days old and safe for now.'; end if;
  if m.power > 4 * t.power + 500 then return 'They''re far too small for an army like yours.'; end if;
  gap := case when p_kind = 'scout' then interval '10 minutes' else interval '1 hour' end;
  select max(at) into last_at from public.farm_raids where attacker = p_me and defender = p_t and ((p_kind = 'scout') = (kind = 'scout'));
  if last_at > now() - gap then return format('You hit them not long ago. Again in %s min.', ceil(extract(epoch from (last_at + gap - now())) / 60)); end if;
  if p_kind <> 'scout' then
    select count(*) into n from public.farm_raids where defender = p_t and kind <> 'scout' and won and at > now() - interval '24 hours';
    if n >= 3 then return 'They''ve been raided three times today. Their farm is on guard.'; end if;
  end if;
  return null;
end $$;

create or replace function public.farm_raid(p_target uuid, p_kind text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); why text; m record; t record; en record; ap record; tp record; a numeric; d numeric; atk numeric; def numeric;
        chance numeric; won boolean; safe bigint; expose bigint; take bigint := 0; cap bigint; gid bigint; spoils int := 0; res jsonb; tgear numeric;
begin
  if me is null then raise exception 'Sign in first'; end if;
  if p_kind not in ('attack', 'steal', 'scout') then raise exception 'Unknown raid.'; end if;
  perform pg_advisory_xact_lock(hashtext('farm_raid:' || p_target::text));
  why := public.farm_raid_block(me, p_target, p_kind);
  if why is not null then raise exception '%', why; end if;
  if (select count(*) from public.farm_raids where attacker = me and at > now() - interval '1 hour') >= 20 then raise exception 'That''s 20 raids this hour. Rest your army.'; end if;
  insert into public.war_energy (user_id) values (me) on conflict (user_id) do nothing;
  perform 1 from public.war_energy where user_id = me for update;
  select * into en from public.war_energy_now(me);
  if p_kind = 'scout' then
    if en.scouts < 1 then raise exception 'Out of scouts. One comes back every 12 minutes, or eat a Blood Apple.'; end if;
    update public.war_energy set scouts = en.scouts - 1, scouts_at = now() where user_id = me;
  else
    if en.raids < 1 then raise exception 'Out of raids. One comes back every 6 minutes, or eat a Blood Apple.'; end if;
    update public.war_energy set raids = en.raids - 1, raids_at = now() where user_id = me;
  end if;
  select * into m from public.farm_raid_info(me);
  select * into t from public.farm_raid_info(p_target);
  select * into ap from public.army_pow(me);
  select * into tp from public.army_pow(p_target);
  safe := greatest(1000, floor(t.value * 0.1))::bigint;
  expose := greatest(0, t.coins - safe);
  cap := (50000 + floor(m.value * 0.05))::bigint;
  tgear := (public.raid_gear_bonus(p_target, 'might') + public.raid_gear_bonus(p_target, 'magic')) / 2;
  atk := public.war_base(m.lvl) * (1 + m.bonus) + ap.atk;
  def := public.war_base(t.lvl) * (1 + tgear) + tp.def;
  if p_kind = 'attack' then a := atk; d := def; else a := 50 + ap.spy; d := 50 + tp.watch; end if;
  chance := case when p_kind = 'scout' then least(0.95, greatest(0.25, a / greatest(1, a + d))) else least(0.85, greatest(0.15, a / greatest(1, a + d))) end;
  won := random() < chance;
  if won and p_kind = 'attack' then take := least(cap, floor(expose * (0.08 + random() * 0.07)))::bigint; spoils := 2;
  elsif won and p_kind = 'steal' then take := least(cap / 2, floor(expose * (0.03 + random() * 0.05)))::bigint; spoils := 1;
  end if;
  insert into public.farm_raids (attacker, defender, kind, won, coins) values (me, p_target, p_kind, won, take);
  if take > 0 then
    insert into public.farm_grants (user_id, kind, coins, xp, ref, items) values (me, 'farmraid', take, 10, 'raid:' || p_target, '{}'::jsonb) returning id into gid;
    insert into public.farm_grants (user_id, kind, coins, xp, ref, items) values (p_target, 'raided', 0, 0, 'raid:' || me, jsonb_build_object('_lost', take));
  end if;
  if spoils > 0 then perform public.war_give(me, spoils, 0); end if;
  if p_kind = 'attack' then
    insert into public.notifications (user_id, kind, icon, body, link, actor) values (p_target, 'raid', case when won then '🔥' else '🛡️' end,
      case when won and take > 0 then format('%s raided your farm and carried off %s coins.', m.name, take)
           when won then format('%s raided your farm but found nothing past your strongbox.', m.name)
           else format('%s tried to raid your farm and was driven off.', m.name) end, jsonb_build_object('to', 'army'), me);
  elsif p_kind = 'steal' then
    if won and take > 0 then
      insert into public.notifications (user_id, kind, icon, body, link) values (p_target, 'raid', '🕯️', format('Someone slipped into your farm in the night and stole %s coins.', take), jsonb_build_object('to', 'army'));
    elsif not won then
      insert into public.notifications (user_id, kind, icon, body, link, actor) values (p_target, 'raid', '🕯️', format('Your watch caught %s trying to steal from your farm.', m.name), jsonb_build_object('to', 'army'), me);
    end if;
  elsif not won then
    insert into public.notifications (user_id, kind, icon, body, link, actor) values (p_target, 'raid', '🦉', format('Your watch caught %s''s scouts snooping round your farm.', m.name), jsonb_build_object('to', 'army'), me);
  end if;
  res := jsonb_build_object('kind', p_kind, 'won', won, 'chance', round(chance * 100), 'coins', take, 'grant', gid, 'xp', case when take > 0 then 10 else 0 end,
    'spoils', spoils, 'name', t.name, 'target', p_target);
  if p_kind = 'scout' and won then
    res := res || jsonb_build_object('report', jsonb_build_object('coins', t.coins, 'safe', safe, 'exposed', expose, 'lvl', t.lvl,
      'atk', tp.atk, 'def', tp.def, 'spy', tp.spy, 'watch', tp.watch,
      'attack_chance', round(least(0.85, greatest(0.15, atk / greatest(1, atk + def))) * 100),
      'steal_chance', round(least(0.85, greatest(0.15, (50 + ap.spy) / (100 + ap.spy + tp.watch))) * 100)));
  end if;
  return res || jsonb_build_object('energy', (select to_jsonb(x) from public.war_energy_now(me) x));
end $$;

-- farms you could raid, nearest your size first (others see a band, never the number)
create or replace function public.farm_raid_targets() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); m record; res jsonb;
begin
  if me is null then raise exception 'Sign in first'; end if;
  select * into m from public.farm_raid_info(me);
  select coalesce(jsonb_agg(q.x - 'p' order by abs(ln(greatest(1, (q.x->>'p')::numeric) / greatest(1, m.power)))), '[]'::jsonb) into res from (
    select jsonb_build_object('id', f.user_id, 'name', public.player_name(f.user_id), 'band', public.army_band(f.user_id),
      'p', (select a.atk + a.def + a.spy + a.watch from public.army_pow(f.user_id) a),
      'lvl', (select r.lvl from public.raid_fighter(f.user_id) r),
      'why', public.farm_raid_block(me, f.user_id, 'attack'), 'scout_why', public.farm_raid_block(me, f.user_id, 'scout')) as x
    from public.farms f where f.user_id <> me and jsonb_typeof(f.state->'army') = 'object' order by f.updated_at desc limit 60) q;
  return jsonb_build_object('me', jsonb_build_object('ok', m.ok, 'power', m.power, 'band', public.army_band(me)), 'targets', res,
    'energy', (select to_jsonb(x) from public.war_energy_now(me) x));
end $$;

-- the chronicle: raids on your farm and by you (a thief who got away has no name; a scout who got through left no trace)
create or replace function public.farm_raid_log() returns jsonb
language sql security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('at', r.at, 'kind', r.kind, 'won', r.won, 'coins', r.coins, 'mine', r.attacker = auth.uid(),
      'who', case when r.attacker = auth.uid() then public.player_name(r.defender) when r.kind = 'steal' and r.won then null else public.player_name(r.attacker) end)
      order by r.at desc), '[]'::jsonb)
  from (select * from public.farm_raids where (attacker = auth.uid() or defender = auth.uid())
          and not (defender = auth.uid() and kind = 'scout' and won) order by at desc limit 30) r;
$$;

do $do$
declare src text;
begin
  select pg_get_functiondef('public.svc_act(uuid, text, jsonb)'::regprocedure) into src;
  if position('farm_raid' in src) = 0 then
    src := replace(src, '    when ''war_status'' then r := public.war_status();', '    when ''war_status'' then r := public.war_status();
    when ''farm_raid'' then r := public.farm_raid((p_args->>''p_target'')::uuid, p_args->>''p_kind'');
    when ''farm_raid_targets'' then r := public.farm_raid_targets();
    when ''farm_raid_log'' then r := public.farm_raid_log();');
    if position('farm_raid' in src) = 0 then raise exception 'svc_act did not take the raid patch'; end if;
    execute src;
  end if;
end $do$;

revoke all on function public.farm_raid_info(uuid), public.farm_raid_block(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.farm_raid(uuid, text), public.farm_raid_targets(), public.farm_raid_log() from public, anon;
grant execute on function public.farm_raid(uuid, text), public.farm_raid_targets(), public.farm_raid_log() to authenticated;
