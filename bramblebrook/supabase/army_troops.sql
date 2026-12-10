-- Soldiers: one army that fights, dies and comes back (Max: "Armies die and replenish, that's just how it works").
-- Village bosses, war raids, farm attacks and the Herald all spend soldiers instead of courage and raid bars. Losses
-- are a share of the army; the whole army is back within the hour. A war drum (shrine) makes losses smaller, a
-- Blood Apple brings everyone back, and fewer soldiers ready means a weaker blow (70% with nobody, 100% with all).
-- The server keeps only how much of the army is down; how many men that is (crews plus the levy) is the game's to show.
-- Village bosses also became sagas: each chapter has one health bar, weak to Might, Magic or both.
-- Old screens keep working: courage and raids are still sent, worked out from the soldiers.

create table if not exists public.army_troops (
  user_id uuid primary key references auth.users(id) on delete cascade,
  lost numeric not null default 0 check (lost >= 0 and lost <= 1),
  at timestamptz not null default now()
);
alter table public.army_troops enable row level security;
revoke all on public.army_troops from anon, authenticated;

-- how much of the army is ready now: the fallen come back steadily, all of them within the hour
create or replace function public.army_ready(p_user uuid) returns numeric
language sql stable security definer set search_path to '' as $$
  select coalesce((select greatest(0, least(1, 1 - greatest(0, t.lost - extract(epoch from (now() - t.at)) / 3600)))
    from public.army_troops t where t.user_id = p_user), 1)::numeric;
$$;

-- what one attack costs, as a share of the army; the war drum (shrine, up to 6) cuts losses by up to a third
create or replace function public.army_cost(p_user uuid, p_kind text) returns numeric
language sql stable security definer set search_path to '' as $$
  select (case p_kind when 'boss' then 0.08 when 'steal' then 0.06 else 0.10 end) * 12.0 / (12 + s.shrine)
  from public.army_pow(p_user) s;
$$;

-- enough soldiers for this attack? Holds the row until the attack is done; says how much of the army was ready
create or replace function public.army_check(p_user uuid, p_need numeric) returns numeric
language plpgsql security definer set search_path to '' as $$
declare r numeric;
begin
  insert into public.army_troops (user_id) values (p_user) on conflict (user_id) do nothing;
  perform 1 from public.army_troops where user_id = p_user for update;
  r := public.army_ready(p_user);
  if r < p_need - 0.000001 then raise exception 'Not enough soldiers. They come back within the hour, or eat a Blood Apple.'; end if;
  return r;
end $$;

-- the soldiers who fell; returns the share of the army actually lost
create or replace function public.army_lose(p_user uuid, p_ready numeric, p_loss numeric) returns numeric
language sql security definer set search_path to '' as $$
  update public.army_troops set lost = least(1, greatest(0, 1 - p_ready) + greatest(0, p_loss)), at = now() where user_id = p_user
  returning least(greatest(0, p_ready), greatest(0, p_loss));
$$;

-- what the screens need: how much is ready, how fast it comes back, and what each kind of attack costs
create or replace function public.army_troops_json(p_user uuid) returns jsonb
language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('ready', round(public.army_ready(p_user), 4), 'secs', 3600,
    'boss', round(public.army_cost(p_user, 'boss'), 4), 'raid', round(public.army_cost(p_user, 'raid'), 4), 'steal', round(public.army_cost(p_user, 'steal'), 4));
$$;

revoke all on function public.army_ready(uuid) from public, anon, authenticated;
revoke all on function public.army_cost(uuid, text) from public, anon, authenticated;
revoke all on function public.army_check(uuid, numeric) from public, anon, authenticated;
revoke all on function public.army_lose(uuid, numeric, numeric) from public, anon, authenticated;
revoke all on function public.army_troops_json(uuid) from public, anon, authenticated;
grant execute on function public.army_ready(uuid), public.army_cost(uuid, text), public.army_check(uuid, numeric),
  public.army_lose(uuid, numeric, numeric), public.army_troops_json(uuid) to service_role;

-- old screens: courage and raids, worked out from the soldiers
create or replace function public.raid_courage(p_user uuid) returns numeric
language sql stable security definer set search_path to '' as $$
  select public.army_ready(p_user) / public.army_cost(p_user, 'boss');
$$;

create or replace function public.war_energy_now(p_user uuid, out raids numeric, out scouts numeric) returns record
language sql stable security definer set search_path to '' as $$
  select public.army_ready(p_user) / public.army_cost(p_user, 'raid'),
         coalesce((select least(5, e.scouts + extract(epoch from (now() - e.scouts_at)) / 720) from public.war_energy e where e.user_id = p_user), 5);
$$;

-- a village boss attack: one button. The chapter has one health bar; the blow lands on your own side first (Might
-- for fighters, rogues and rangers, Magic for wizards, clerics and bards) and the rest on the other. A chapter is weak
-- to whichever side it holds more of, or to both when they're even, and a class it's weak to hits half again as hard.
create or replace function public.raid_hit(p_kind text)
 returns jsonb language plpgsql security definer set search_path to '' as $function$
declare v uuid; r public.village_raids; d public.raid_boss_defs; ph jsonb; needm int; needg int; mine text; weak text; put int;
        gm int; gg int; f record; matched boolean; dmg int; done_phase boolean := false; won boolean := false; bonus numeric; am numeric;
        cost numeric; ready numeric; lost numeric;
begin
  v := public.my_village();
  if v is null then raise exception 'Join a village first.'; end if;
  if p_kind not in ('attack', 'might', 'magic') then raise exception 'Unknown attack.'; end if;
  perform public.raid_settle(v);
  select * into r from public.village_raids where village_id = v and status = 'active' for update;
  if not found then raise exception 'There is no boss to fight right now.'; end if;
  select * into d from public.raid_boss_defs where id = r.boss;
  ph := d.phases -> r.phase;
  needm := (ph->>'might')::int * r.scale;
  needg := (ph->>'magic')::int * r.scale;
  cost := public.army_cost(auth.uid(), 'boss');
  ready := public.army_check(auth.uid(), cost);
  select * into f from public.raid_fighter(auth.uid());
  mine := case when f.cls in ('wizard', 'cleric', 'bard') then 'magic' else 'might' end;
  weak := case when (ph->>'might')::int > (ph->>'magic')::int then 'might' when (ph->>'magic')::int > (ph->>'might')::int then 'magic' else 'both' end;
  matched := coalesce(f.cls, '') in ('fighter', 'rogue', 'ranger', 'wizard', 'cleric', 'bard') and (weak = 'both' or weak = mine);
  bonus := public.farmhand_bonus(auth.uid()) + greatest(public.raid_gear_bonus(auth.uid(), 'might'), public.raid_gear_bonus(auth.uid(), 'magic'));
  am := 1 + 0.5 * (public.army_mult((select a.atk from public.army_pow(auth.uid()) a)) - 1);
  dmg := greatest(1, least(500, round((25 + 3 * (greatest(1, f.lvl) - 1)) * (case when matched then 1.5 else 1 end) * (0.9 + random() * 0.2)
    * (1 + bonus) * am * (0.7 + 0.3 * ready))))::int;
  lost := public.army_lose(auth.uid(), ready, (cost * (0.75 + random() * 0.5))::numeric);
  if mine = 'might' then
    put := least(dmg, greatest(0, needm - r.might)); gm := put; gg := least(dmg - put, greatest(0, needg - r.magic));
  else
    put := least(dmg, greatest(0, needg - r.magic)); gg := put; gm := least(dmg - put, greatest(0, needm - r.might));
  end if;
  r.might := r.might + gm;
  r.magic := r.magic + gg;
  insert into public.raid_hits (raid_id, user_id, actions, might, magic) values (r.id, auth.uid(), 1, gm, gg)
    on conflict (raid_id, user_id) do update set actions = public.raid_hits.actions + 1,
      might = public.raid_hits.might + excluded.might, magic = public.raid_hits.magic + excluded.magic;
  if r.might >= needm and r.magic >= needg then
    done_phase := true;
    if r.phase + 1 >= jsonb_array_length(d.phases) then
      won := true;
      update public.village_raids set might = r.might, magic = r.magic, status = 'won', done_at = now() where id = r.id;
    else
      update public.village_raids set phase = r.phase + 1, might = 0, magic = 0 where id = r.id;
    end if;
  else
    update public.village_raids set might = r.might, magic = r.magic where id = r.id;
  end if;
  return public.raid_status() || jsonb_build_object('hit', jsonb_build_object('dmg', gm + gg, 'swing', dmg, 'matched', matched, 'kind', 'attack', 'weak', weak,
    'phase_done', done_phase, 'won', won, 'bonus', round(((1 + bonus) * am - 1) * 100), 'army', round(am, 2), 'lost', round(lost, 4), 'ready', round(ready, 4)));
end $function$;

create or replace function public.raid_status()
 returns jsonb language plpgsql security definer set search_path to '' as $function$
declare v uuid; r public.village_raids; res jsonb; reward jsonb; bc numeric;
begin
  v := public.my_village();
  if v is null then return jsonb_build_object('in_village', false); end if;
  perform public.raid_settle(v);
  select * into r from public.village_raids where village_id = v order by started_at desc limit 1;
  select to_jsonb(x) into reward from (
    select h.raid_id, d.n as boss_name, rr.status, h.actions, d.tier,
      (h.actions * d.coin_per_action * case when rr.status = 'won' then 1 else 0.5 end
        + case when rr.status = 'won' and h.actions >= 3 then d.victory_bonus else 0 end)::int as coins,
      (h.actions * (15 + 4 * (d.tier - 1)) * case when rr.status = 'won' then 1 else 0.5 end)::int as xp
    from public.raid_hits h join public.village_raids rr on rr.id = h.raid_id join public.raid_boss_defs d on d.id = rr.boss
    where h.user_id = auth.uid() and not h.claimed and rr.status <> 'active'
    order by rr.done_at desc limit 1) x;
  bc := public.army_cost(auth.uid(), 'boss');
  res := jsonb_build_object(
    'in_village', true,
    'role', (select role from public.village_members where user_id = auth.uid()),
    'defs', (select coalesce(jsonb_agg(to_jsonb(d) order by d.sort), '[]'::jsonb) from public.raid_boss_defs d),
    'tiers', (select coalesce(jsonb_agg(to_jsonb(t) order by t.tier), '[]'::jsonb) from public.raid_tiers t),
    'pity', (select coalesce(jsonb_object_agg(p.tier, p.misses), '{}'::jsonb) from public.raid_gear_pity p where p.user_id = auth.uid()),
    'beaten', public.raid_beaten(v),
    'troops', public.army_troops_json(auth.uid()),
    'courage', round(public.raid_courage(auth.uid()), 3), 'courage_max', round(1 / bc, 2), 'courage_secs', round(3600 * bc),
    'army', round(1 + 0.5 * (public.army_mult((select a.atk from public.army_pow(auth.uid()) a)) - 1), 2),
    'fighter', (select to_jsonb(f) from public.raid_fighter(auth.uid()) f),
    'bonus', public.farmhand_bonus(auth.uid()),
    'reward', reward,
    'now', now());
  if r.id is not null and (r.status = 'active' or r.done_at > now() - interval '1 day') then
    res := res || jsonb_build_object(
      'raid', to_jsonb(r),
      'mine', (select to_jsonb(h) from public.raid_hits h where h.raid_id = r.id and h.user_id = auth.uid()),
      'top', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (
        select h.user_id, h.actions, h.might + h.magic as damage from public.raid_hits h where h.raid_id = r.id order by h.might + h.magic desc, h.actions desc limit 10) t),
      'dealt', (select coalesce(sum(h.might + h.magic), 0) from public.raid_hits h where h.raid_id = r.id),
      'fighters', (select count(*) from public.raid_hits h where h.raid_id = r.id));
  end if;
  return res;
end $function$;

-- a raid in a village war: costs soldiers, more if it goes badly; fewer soldiers ready hits softer
create or replace function public.war_raid(p_target text)
 returns jsonb language plpgsql security definer set search_path to '' as $function$
declare me uuid := auth.uid(); v uuid; w public.village_wars; myside text; t record; a record; scouted boolean; atk numeric; atk0 numeric; def numeric;
        chance numeric; dmg int; ap record; won boolean; pts int; coins bigint := 0; mult numeric; last_at timestamptz; gid bigint;
        cost numeric; ready numeric; lost numeric;
begin
  if me is null then raise exception 'Sign in first'; end if;
  v := public.my_village();
  if v is null then raise exception 'Join a village first.'; end if;
  perform public.war_settle_village(v);
  select * into w from public.village_wars where status = 'active' and (attacker = v or defender = v) order by id desc limit 1 for update;
  if not found then raise exception 'Your village isn''t at war right now.'; end if;
  myside := case when w.attacker = v then 'attacker' else 'defender' end;
  select * into t from public.war_target(w, myside, p_target);
  if not t.ok then raise exception 'They aren''t on the other side.'; end if;
  cost := public.army_cost(me, 'raid');
  ready := public.army_check(me, cost);
  select max(at) into last_at from public.war_hits where war_id = w.id and user_id = me and target = p_target;
  if last_at > now() - interval '5 minutes' then
    raise exception 'You just raided %. Try someone else, or wait %.', t.name, to_char((last_at + interval '5 minutes') - now(), 'FMMI:SS');
  end if;
  if (select count(*) from public.war_hits where user_id = me and at > now() - interval '1 hour') >= 30 then
    raise exception 'That''s 30 raids this hour. Rest your arm for a bit.';
  end if;
  select * into a from public.war_attack(me);
  scouted := exists (select 1 from public.war_scouts where war_id = w.id and user_id = me and target = p_target and not used);
  select * into ap from public.army_pow(me);
  atk0 := (public.war_base(a.lvl) * (1 + a.bonus) + ap.atk) * case when scouted then 1.25 else 1 end;
  atk := atk0 * (0.7 + 0.3 * ready);
  def := case when w.defender is null then greatest(t.defence, atk0 * 0.6) else t.defence end;
  chance := least(0.85, greatest(0.15, atk / greatest(1, atk + def)));
  dmg := least(500, round(public.war_base(a.lvl) * 1.5 * (0.9 + random() * 0.2) * (1 + a.bonus) * public.army_mult(ap.atk) * case when scouted then 1.25 else 1 end * (0.7 + 0.3 * ready)))::int;
  won := random() < chance;
  lost := public.army_lose(me, ready, (cost * case when won then 0.6 + random() * 0.4 else 1.1 + random() * 0.4 end)::numeric);
  if scouted then update public.war_scouts set used = true where war_id = w.id and user_id = me and target = p_target; end if;
  if won then
    pts := dmg;
    select greatest(1, power(greatest(0, coalesce(fm.value, 0))::numeric / 20000, 0.8)) into mult from public.farms fm where fm.user_id = me;
    coins := round(dmg * 0.6 * coalesce(mult, 1) * (1 + public.farmhand_plunder(me)));
    insert into public.farm_grants (user_id, kind, coins, xp, ref, items) values (me, 'war', greatest(0, coins), 20, 'war:' || w.id, '{}'::jsonb) returning id into gid;
    perform public.war_give(me, 2, 0);
    if myside = 'attacker' then update public.village_wars set attacker_score = attacker_score + pts where id = w.id;
    else update public.village_wars set defender_score = defender_score + pts where id = w.id; end if;
  else
    pts := greatest(1, round(dmg / 2.0))::int;
    if myside = 'attacker' then update public.village_wars set defender_score = defender_score + pts where id = w.id;
    else update public.village_wars set attacker_score = attacker_score + pts where id = w.id; end if;
  end if;
  insert into public.war_hits (war_id, user_id, side, target, won, points, coins, scouted) values (w.id, me, myside, p_target, won, pts, coins, scouted);
  insert into public.war_fighters (war_id, user_id, side, raids, wins, points, coins) values (w.id, me, myside, 1, case when won then 1 else 0 end, case when won then pts else 0 end, coins)
    on conflict (war_id, user_id) do update set raids = public.war_fighters.raids + 1, wins = public.war_fighters.wins + excluded.wins,
      points = public.war_fighters.points + excluded.points, coins = public.war_fighters.coins + excluded.coins;
  return public.war_status() || jsonb_build_object('hit', jsonb_build_object('won', won, 'chance', round(chance * 100), 'points', pts, 'coins', coins,
    'spoils', case when won then 2 else 0 end, 'scouted', scouted, 'target', t.name, 'grant', gid, 'xp', case when won then 20 else 0 end,
    'army', round(public.army_mult(ap.atk), 2), 'lost', round(lost, 4)));
end $function$;

-- raiding another farm: attack and steal cost soldiers (stealing fewer), scouting still uses scouts
create or replace function public.farm_raid(p_target uuid, p_kind text)
 returns jsonb language plpgsql security definer set search_path to '' as $function$
declare me uuid := auth.uid(); why text; m record; t record; en record; ap record; tp record; a numeric; d numeric; atk numeric; def numeric;
        chance numeric; won boolean; safe bigint; expose bigint; take bigint := 0; cap bigint; gid bigint; spoils int := 0; res jsonb; tgear numeric;
        cost numeric; ready numeric; lost numeric := 0;
begin
  if me is null then raise exception 'Sign in first'; end if;
  if p_kind not in ('attack', 'steal', 'scout') then raise exception 'Unknown raid.'; end if;
  perform pg_advisory_xact_lock(hashtext('farm_raid:' || p_target::text));
  why := public.farm_raid_block(me, p_target, p_kind);
  if why is not null then raise exception '%', why; end if;
  if (select count(*) from public.farm_raids where attacker = me and at > now() - interval '1 hour') >= 20 then raise exception 'That''s 20 raids this hour. Rest your army.'; end if;
  if p_kind = 'scout' then
    insert into public.war_energy (user_id) values (me) on conflict (user_id) do nothing;
    perform 1 from public.war_energy where user_id = me for update;
    select * into en from public.war_energy_now(me);
    if en.scouts < 1 then raise exception 'Out of scouts. One comes back every 12 minutes, or eat a Blood Apple.'; end if;
    update public.war_energy set scouts = en.scouts - 1, scouts_at = now() where user_id = me;
    ready := public.army_ready(me);
  else
    cost := public.army_cost(me, case when p_kind = 'steal' then 'steal' else 'raid' end);
    ready := public.army_check(me, cost);
  end if;
  select * into m from public.farm_raid_info(me);
  select * into t from public.farm_raid_info(p_target);
  select * into ap from public.army_pow(me);
  select * into tp from public.army_pow(p_target);
  safe := greatest(1000, floor(t.value * 0.1))::bigint;
  expose := greatest(0, t.coins - safe);
  cap := (50000 + floor(m.value * 0.05))::bigint;
  tgear := (public.raid_gear_bonus(p_target, 'might') + public.raid_gear_bonus(p_target, 'magic')) / 2;
  atk := (public.war_base(m.lvl) * (1 + m.bonus) + ap.atk) * (0.7 + 0.3 * ready);
  def := public.war_base(t.lvl) * (1 + tgear) + tp.def;
  if p_kind = 'attack' then a := atk; d := def; else a := 50 + ap.spy; d := 50 + tp.watch; end if;
  chance := case when p_kind = 'scout' then least(0.95, greatest(0.25, a / greatest(1, a + d))) else least(0.85, greatest(0.15, a / greatest(1, a + d))) end;
  won := random() < chance;
  if p_kind <> 'scout' then
    lost := public.army_lose(me, ready, (cost * case when won then 0.6 + random() * 0.4 else 1.1 + random() * 0.4 end)::numeric);
  end if;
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
    'spoils', spoils, 'name', t.name, 'target', p_target, 'lost', round(lost, 4));
  if p_kind = 'scout' and won then
    res := res || jsonb_build_object('report', jsonb_build_object('coins', t.coins, 'safe', safe, 'exposed', expose, 'lvl', t.lvl,
      'atk', tp.atk, 'def', tp.def, 'spy', tp.spy, 'watch', tp.watch,
      'attack_chance', round(least(0.85, greatest(0.15, atk / greatest(1, atk + def))) * 100),
      'steal_chance', round(least(0.85, greatest(0.15, (50 + ap.spy) / (100 + ap.spy + tp.watch))) * 100)));
  end if;
  return res || jsonb_build_object('energy', (select to_jsonb(x) from public.war_energy_now(me) x), 'troops', public.army_troops_json(me));
end $function$;

-- a Blood Apple brings every soldier back (raids, courage and troops all mean that now), or refills scouts
create or replace function public.war_apple(p_kind text)
 returns jsonb language plpgsql security definer set search_path to '' as $function$
declare me uuid := auth.uid(); n int;
begin
  if me is null then raise exception 'Sign in first'; end if;
  if p_kind not in ('raids', 'scouts', 'courage', 'troops') then raise exception 'Unknown refill.'; end if;
  select apples into n from public.war_purse where user_id = me for update;
  if coalesce(n, 0) < 1 then raise exception 'No Blood Apples. Win wars and bosses, or buy them with War Spoils in the Market.'; end if;
  update public.war_purse set apples = apples - 1 where user_id = me;
  if p_kind = 'scouts' then
    insert into public.war_energy (user_id, scouts, scouts_at) values (me, 5, now()) on conflict (user_id) do update set scouts = 5, scouts_at = now();
  else
    insert into public.army_troops (user_id, lost, at) values (me, 0, now()) on conflict (user_id) do update set lost = 0, at = now();
  end if;
  return public.war_status() || jsonb_build_object('ate', p_kind);
end $function$;

-- the Herald of the Red Moon: soldiers too
create or replace function public.world_boss_hit()
 returns jsonb language plpgsql security definer set search_path to '' as $function$
declare me uuid := auth.uid(); b public.world_boss; f record; bonus numeric; am numeric; dmg int; mult numeric; coins bigint; gid bigint; won boolean := false;
        cost numeric; ready numeric; lost numeric;
begin
  if me is null then raise exception 'Sign in first'; end if;
  b := public.world_boss_now();
  if b.id is null then raise exception 'The Herald only walks under the Blood Moon, 25 to 31 October.'; end if;
  select * into b from public.world_boss where id = b.id for update;
  if b.status <> 'active' then raise exception 'The Herald has already fallen.'; end if;
  cost := public.army_cost(me, 'boss');
  ready := public.army_check(me, cost);
  select * into f from public.raid_fighter(me);
  bonus := public.farmhand_bonus(me) + greatest(public.raid_gear_bonus(me, 'might'), public.raid_gear_bonus(me, 'magic'));
  am := 1 + 0.5 * (public.army_mult((select a.atk from public.army_pow(me) a)) - 1);
  dmg := greatest(1, least(500, round((25 + 3 * (greatest(1, f.lvl) - 1)) * 1.25 * (0.9 + random() * 0.2) * (1 + bonus) * am * (0.7 + 0.3 * ready))))::int;
  dmg := least(dmg, b.hp)::int;
  lost := public.army_lose(me, ready, (cost * (0.75 + random() * 0.5))::numeric);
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
  return public.world_boss_status() || jsonb_build_object('hit', jsonb_build_object('dmg', dmg, 'coins', coins, 'grant', gid, 'xp', 5, 'won', won, 'lost', round(lost, 4)));
end $function$;

-- the long status functions: change only the lines that counted courage and raids
do $patch$
declare src text; out text;
begin
  src := pg_get_functiondef('public.war_status()'::regprocedure);
  out := replace(src, $a$'raids_max', 10 + ap.shrine, 'raids_secs', 360$a$,
                      $a$'raids_max', round(1 / public.army_cost(me, 'raid'), 2), 'raids_secs', round(3600 * public.army_cost(me, 'raid'))$a$);
  out := replace(out, $a$'courage_max', 12 + ap.shrine),$a$,
                      $a$'courage_max', round(1 / public.army_cost(me, 'boss'), 2)),
    'troops', public.army_troops_json(me),$a$);
  if out = src or position('army_troops_json' in out) = 0 or position('raids_secs'', 360' in out) > 0 then raise exception 'war_status did not patch'; end if;
  execute out;

  src := pg_get_functiondef('public.world_boss_status()'::regprocedure);
  out := replace(src, $a$'courage_max', 12 + (select a.shrine from public.army_pow(me) a), 'courage_secs', 300,$a$,
                      $a$'courage_max', round(1 / public.army_cost(me, 'boss'), 2), 'courage_secs', round(3600 * public.army_cost(me, 'boss')), 'troops', public.army_troops_json(me),$a$);
  out := replace(out, $a$'courage', public.raid_courage(me));$a$, $a$'courage', public.raid_courage(me), 'troops', public.army_troops_json(me));$a$);
  if out = src or position('army_troops_json' in out) = 0 then raise exception 'world_boss_status did not patch'; end if;
  execute out;

  src := pg_get_functiondef('public.farm_raid_targets()'::regprocedure);
  out := replace(src, $a$'energy', (select to_jsonb(x) from public.war_energy_now(me) x));$a$,
                      $a$'energy', (select to_jsonb(x) from public.war_energy_now(me) x), 'troops', public.army_troops_json(me));$a$);
  if out = src then raise exception 'farm_raid_targets did not patch'; end if;
  execute out;
end $patch$;
