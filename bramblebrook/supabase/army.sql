-- Your army (src/js/83-army.js, src/content/army.json): the farm's lands and buildings feed wars and bosses.
-- The engine keeps state.army.pow ({atk, def, spy, watch}) and state.army.shrine in step with the buildings, and the
-- server's copy of the farm (public.farms.state) is its own replay, so these numbers are the server's own.
--   raids:    attack = level base x (1 + gear + farmhands) + army Attack; defence = their base x (1 + gear) + army Defence.
--             Raider camps defend at 60% of the raider's attack, so they stay a fair fight at any size.
--             Damage x (1 + log4(1 + Attack / 250)), still capped at 500.
--   scouting: (50 + your Spying) / (100 + your Spying + their Watch), 25% to 95%. A camp watches at 40% of your Spying.
--   bosses:   damage x (1 + half of the raid multiplier's extra), capped at 500 like everything else.
--   shrine:   each tier adds 1 to your most courage and most raids.

create or replace function public.army_num(j jsonb) returns numeric
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(j) = 'number' then least(1e9, greatest(0, (j #>> '{}')::numeric)) else 0 end $$;

create or replace function public.army_pow(p_user uuid, out atk numeric, out def numeric, out spy numeric, out watch numeric, out shrine int)
language sql stable security definer set search_path = '' as $$
  select coalesce(public.army_num(f.state->'army'->'pow'->'atk'), 0), coalesce(public.army_num(f.state->'army'->'pow'->'def'), 0),
         coalesce(public.army_num(f.state->'army'->'pow'->'spy'), 0), coalesce(public.army_num(f.state->'army'->'pow'->'watch'), 0),
         least(6, coalesce(public.army_num(f.state->'army'->'shrine'), 0))::int
  from (select 1) one left join public.farms f on f.user_id = p_user;
$$;

create or replace function public.army_mult(p_atk numeric) returns numeric
language sql immutable set search_path = '' as $$ select 1 + ln(1 + greatest(0, coalesce(p_atk, 0)) / 250) / ln(4) $$;

-- what other players see of someone's army: a band, never the number
create or replace function public.army_band(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when p < 1000 then 'under 1k' when p < 10000 then '1k–10k' when p < 100000 then '10k–100k' when p < 1000000 then '100k–1m' else '1m+' end
  from (select a.atk + a.def + a.spy + a.watch as p from public.army_pow(p_user) a) x;
$$;

-- ---------- the shrine: more courage and more raids ----------
create or replace function public.raid_courage(p_user uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce((select least(12 + s.shrine, energy + extract(epoch from (now() - at)) / 300) from public.raid_energy where user_id = p_user), 12 + s.shrine)
  from public.army_pow(p_user) s;
$$;

create or replace function public.war_energy_now(p_user uuid, out raids numeric, out scouts numeric)
language sql stable security definer set search_path = '' as $$
  select coalesce((select least(10 + s.shrine, e.raids + extract(epoch from (now() - e.raids_at)) / 360) from public.war_energy e where e.user_id = p_user), 10 + s.shrine),
         coalesce((select least(5, e.scouts + extract(epoch from (now() - e.scouts_at)) / 720) from public.war_energy e where e.user_id = p_user), 5)
  from public.army_pow(p_user) s;
$$;

create or replace function public.war_apple(p_kind text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); n int; sh int;
begin
  if me is null then raise exception 'Sign in first'; end if;
  if p_kind not in ('raids', 'scouts', 'courage') then raise exception 'Unknown refill.'; end if;
  select apples into n from public.war_purse where user_id = me for update;
  if coalesce(n, 0) < 1 then raise exception 'No Blood Apples. Win wars and bosses, or buy them with War Spoils in the Market.'; end if;
  update public.war_purse set apples = apples - 1 where user_id = me;
  select a.shrine into sh from public.army_pow(me) a;
  if p_kind = 'raids' then
    insert into public.war_energy (user_id, raids, raids_at) values (me, 10 + sh, now()) on conflict (user_id) do update set raids = 10 + sh, raids_at = now();
  elsif p_kind = 'scouts' then
    insert into public.war_energy (user_id, scouts, scouts_at) values (me, 5, now()) on conflict (user_id) do update set scouts = 5, scouts_at = now();
  else
    insert into public.raid_energy (user_id, energy, at) values (me, 12 + sh, now()) on conflict (user_id) do update set energy = 12 + sh, at = now();
  end if;
  return public.war_status() || jsonb_build_object('ate', p_kind);
end $$;

-- ---------- a war target's defence counts their army ----------
create or replace function public.war_target(w public.village_wars, p_side text, p_target text,
  out ok boolean, out name text, out cls text, out lvl int, out defence numeric, out gear jsonb)
language plpgsql stable security definer set search_path = '' as $$
declare enemy uuid; t uuid; fj jsonb; fr record;
begin
  ok := false;
  if p_side = 'attacker' and w.defender is null then
    select x into fj from jsonb_array_elements(coalesce(w.camp->'fighters', '[]'::jsonb)) x where x->>'id' = p_target limit 1;
    if fj is null then return; end if;
    ok := true; name := fj->>'name'; cls := fj->>'cls'; lvl := greatest(1, (fj->>'lvl')::int);
    defence := public.war_base(lvl) * (1 + lvl * 0.02); gear := '[]'::jsonb;
    return;
  end if;
  enemy := case when p_side = 'attacker' then w.defender else w.attacker end;
  if p_target !~ '^[0-9a-f-]{36}$' then return; end if;
  t := p_target::uuid;
  if not exists (select 1 from public.village_members m where m.village_id = enemy and m.user_id = t) then return; end if;
  select * into fr from public.raid_fighter(t);
  ok := true; name := public.player_name(t); cls := nullif(fr.cls, ''); lvl := greatest(1, fr.lvl);
  defence := public.war_base(lvl) * (1 + (public.raid_gear_bonus(t, 'might') + public.raid_gear_bonus(t, 'magic')) / 2) + (select a.def from public.army_pow(t) a);
  select coalesce(jsonb_agg(w2.item), '[]'::jsonb) into gear
    from public.farms fm cross join lateral jsonb_each_text(case when jsonb_typeof(fm.state->'gear') = 'object' then fm.state->'gear' else '{}'::jsonb end) w2(slot, item)
    where fm.user_id = t and coalesce(w2.item, '') <> '' and jsonb_typeof(fm.state->'inv'->w2.item) = 'number' and (fm.state->'inv'->>w2.item)::numeric > 0;
end $$;

-- ---------- raids: your army's attack, damage and the camps that rise to meet it ----------
create or replace function public.war_raid(p_target text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); v uuid; w public.village_wars; myside text; t record; a record; en record; scouted boolean; atk numeric; def numeric;
        chance numeric; dmg int; ap record; won boolean; pts int; coins bigint := 0; mult numeric; last_at timestamptz; gid bigint;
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
  insert into public.war_energy (user_id) values (me) on conflict (user_id) do nothing;
  perform 1 from public.war_energy where user_id = me for update;
  select * into en from public.war_energy_now(me);
  if en.raids < 1 then raise exception 'Out of raids. One comes back every 6 minutes, or eat a Blood Apple.'; end if;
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
  atk := (public.war_base(a.lvl) * (1 + a.bonus) + ap.atk) * case when scouted then 1.25 else 1 end;
  -- a raider camp stands up to whoever raids it, so it's a fair fight at any size
  def := case when w.defender is null then greatest(t.defence, atk * 0.6) else t.defence end;
  chance := least(0.85, greatest(0.15, atk / greatest(1, atk + def)));
  dmg := least(500, round(public.war_base(a.lvl) * 1.5 * (0.9 + random() * 0.2) * (1 + a.bonus) * public.army_mult(ap.atk) * case when scouted then 1.25 else 1 end))::int;
  won := random() < chance;
  update public.war_energy set raids = en.raids - 1, raids_at = now() where user_id = me;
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
    'spoils', case when won then 2 else 0 end, 'scouted', scouted, 'target', t.name, 'grant', gid, 'xp', case when won then 20 else 0 end, 'army', round(public.army_mult(ap.atk), 2)));
end $$;

-- ---------- scouting: Spying against Watch ----------
create or replace function public.war_scout(p_target text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); v uuid; w public.village_wars; myside text; t record; a record; en record; atk numeric; def numeric;
        ap record; tw numeric; odds numeric; ok boolean;
begin
  if me is null then raise exception 'Sign in first'; end if;
  v := public.my_village();
  if v is null then raise exception 'Join a village first.'; end if;
  perform public.war_settle_village(v);
  w := public.war_current(v);
  if w.id is null then raise exception 'Your village isn''t at war right now.'; end if;
  myside := case when w.attacker = v then 'attacker' else 'defender' end;
  select * into t from public.war_target(w, myside, p_target);
  if not t.ok then raise exception 'They aren''t on the other side.'; end if;
  insert into public.war_energy (user_id) values (me) on conflict (user_id) do nothing;
  perform 1 from public.war_energy where user_id = me for update;
  select * into en from public.war_energy_now(me);
  if en.scouts < 1 then raise exception 'Out of scouts. One comes back every 12 minutes, or eat a Blood Apple.'; end if;
  update public.war_energy set scouts = en.scouts - 1, scouts_at = now() where user_id = me;
  select * into ap from public.army_pow(me);
  -- their watch: a camp's is 40% of your spying (about 7 in 10 get through); a player's is 50 + their Watch
  tw := case when w.defender is null then 0.4 * (50 + ap.spy) else 50 + (select x.watch from public.army_pow(p_target::uuid) x) end;
  odds := least(0.95, greatest(0.25, (50 + ap.spy) / (50 + ap.spy + tw)));
  ok := random() < odds;
  if not ok then
    insert into public.war_fighters (war_id, user_id, side, scouts) values (w.id, me, myside, 1)
      on conflict (war_id, user_id) do update set scouts = public.war_fighters.scouts + 1;
    return public.war_status() || jsonb_build_object('scout', jsonb_build_object('target', p_target, 'name', t.name, 'failed', true, 'odds', round(odds * 100)));
  end if;
  insert into public.war_scouts (war_id, user_id, target) values (w.id, me, p_target)
    on conflict (war_id, user_id, target) do update set used = false, at = now();
  insert into public.war_fighters (war_id, user_id, side, scouts) values (w.id, me, myside, 1)
    on conflict (war_id, user_id) do update set scouts = public.war_fighters.scouts + 1;
  select * into a from public.war_attack(me);
  atk := (public.war_base(a.lvl) * (1 + a.bonus) + ap.atk) * 1.25;
  def := case when w.defender is null then greatest(t.defence, atk * 0.6) else t.defence end;
  return public.war_status() || jsonb_build_object('scout', jsonb_build_object('target', p_target, 'name', t.name, 'cls', t.cls, 'lvl', t.lvl,
    'defence', round(def), 'attack', round(atk), 'gear', t.gear, 'odds', round(odds * 100),
    'power', case when w.defender is null then null else public.army_band(p_target::uuid) end,
    'chance', round(least(0.85, greatest(0.15, atk / greatest(1, atk + def))) * 100)));
end $$;

-- ---------- the war screen: your army, the shrine's maxes, and the other side's power bands ----------
create or replace function public.war_status() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); v uuid; vr public.villages; w public.village_wars; myside text; role text; en record;
        res jsonb; ev public.villages; roster jsonb; logj jsonb; mine jsonb; board jsonb; lastw jsonb; targets jsonb; a_members int;
        my_score bigint; their_score bigint; my_size int; their_size int; camp_pts bigint; ap record;
begin
  if me is null then raise exception 'Sign in first'; end if;
  select * into en from public.war_energy_now(me);
  select * into ap from public.army_pow(me);
  res := jsonb_build_object(
    'army', jsonb_build_object('atk', ap.atk, 'def', ap.def, 'spy', ap.spy, 'watch', ap.watch, 'shrine', ap.shrine, 'mult', round(public.army_mult(ap.atk), 2)),
    'now', now(),
    'energy', jsonb_build_object('raids', round(en.raids, 3), 'raids_max', 10 + ap.shrine, 'raids_secs', 360, 'scouts', round(en.scouts, 3), 'scouts_max', 5, 'scouts_secs', 720,
      'courage', round(public.raid_courage(me), 3), 'courage_max', 12 + ap.shrine),
    'purse', coalesce((select jsonb_build_object('spoils', p.spoils, 'apples', p.apples) from public.war_purse p where p.user_id = me), jsonb_build_object('spoils', 0, 'apples', 0)),
    'shop', coalesce((select jsonb_agg(jsonb_build_object('item', s.item, 'price', s.price,
        'owned', s.item <> 'apple' and exists (select 1 from public.farms fm where fm.user_id = me and jsonb_typeof(fm.state->'inv'->s.item) = 'number' and (fm.state->'inv'->>s.item)::numeric > 0))
        order by s.sort) from public.war_shop s), '[]'::jsonb),
    'rules', jsonb_build_object('hours', 48, 'cooldown_secs', 300, 'per_hour', 30, 'loot_pct', 5, 'loot_cap', 50000, 'shield_days', 3, 'scout_bonus', 25));
  v := public.my_village();
  if v is null then return res || jsonb_build_object('in_village', false); end if;
  perform public.war_settle_village(v);
  select * into vr from public.villages where id = v;
  select m.role into role from public.village_members m where m.user_id = me;
  res := res || jsonb_build_object('in_village', true, 'role', role,
    'village', jsonb_build_object('id', vr.id, 'name', vr.name, 'crest', vr.crest, 'treasury', vr.treasury, 'war_wins', vr.war_wins,
      'war_losses', vr.war_losses, 'camps_beaten', vr.camps_beaten, 'shield', vr.war_shield));
  w := public.war_current(v);
  if w.id is not null then
    myside := case when w.attacker = v then 'attacker' else 'defender' end;
    camp_pts := public.war_camp_points(w);
    if myside = 'attacker' then my_score := w.attacker_score; their_score := w.defender_score + camp_pts; my_size := w.attacker_size; their_size := w.defender_size;
    else my_score := w.defender_score; their_score := w.attacker_score; my_size := w.defender_size; their_size := w.attacker_size; end if;
    if myside = 'attacker' and w.defender is null then
      select coalesce(jsonb_agg(jsonb_build_object('id', x->>'id', 'name', x->>'name', 'cls', x->>'cls', 'lvl', (x->>'lvl')::int,
          'cooldown', coalesce((select greatest(0, 300 - extract(epoch from (now() - max(h.at))))::int from public.war_hits h where h.war_id = w.id and h.user_id = me and h.target = x->>'id'), 0),
          'scouted', exists (select 1 from public.war_scouts s where s.war_id = w.id and s.user_id = me and s.target = x->>'id' and not s.used),
          'mine', (select count(*) from public.war_hits h where h.war_id = w.id and h.user_id = me and h.target = x->>'id'))), '[]'::jsonb)
        into roster from jsonb_array_elements(w.camp->'fighters') x;
      ev := null;
    else
      select * into ev from public.villages where id = case when myside = 'attacker' then w.defender else w.attacker end;
      select coalesce(jsonb_agg(jsonb_build_object('id', m.user_id, 'name', public.player_name(m.user_id), 'cls', nullif(f.cls, ''), 'lvl', greatest(1, f.lvl), 'power', public.army_band(m.user_id),
          'cooldown', coalesce((select greatest(0, 300 - extract(epoch from (now() - max(h.at))))::int from public.war_hits h where h.war_id = w.id and h.user_id = me and h.target = m.user_id::text), 0),
          'scouted', exists (select 1 from public.war_scouts s where s.war_id = w.id and s.user_id = me and s.target = m.user_id::text and not s.used),
          'mine', (select count(*) from public.war_hits h where h.war_id = w.id and h.user_id = me and h.target = m.user_id::text)) order by f.lvl desc), '[]'::jsonb)
        into roster from public.village_members m cross join lateral public.raid_fighter(m.user_id) f where m.village_id = ev.id;
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('who', public.player_name(h.user_id), 'mine', h.user_id = me, 'ours', h.side = myside, 'won', h.won, 'points', h.points,
        'coins', case when h.user_id = me then h.coins else 0 end, 'scouted', h.scouted, 'at', h.at,
        'target', case when w.defender is null then (select x->>'name' from jsonb_array_elements(w.camp->'fighters') x where x->>'id' = h.target limit 1)
                       when h.target ~ '^[0-9a-f-]{36}$' then public.player_name(h.target::uuid) else '?' end) order by h.at desc), '[]'::jsonb)
      into logj from (select * from public.war_hits where war_id = w.id order by at desc limit 25) h;
    select coalesce(jsonb_agg(jsonb_build_object('name', public.player_name(f.user_id), 'me', f.user_id = me, 'raids', f.raids, 'wins', f.wins, 'points', f.points) order by f.points desc), '[]'::jsonb)
      into board from (select * from public.war_fighters where war_id = w.id and side = myside order by points desc limit 12) f;
    mine := coalesce((select jsonb_build_object('raids', f.raids, 'wins', f.wins, 'points', f.points, 'coins', f.coins, 'scouts', f.scouts) from public.war_fighters f where f.war_id = w.id and f.user_id = me),
      jsonb_build_object('raids', 0, 'wins', 0, 'points', 0, 'coins', 0, 'scouts', 0));
    res := res || jsonb_build_object('war', jsonb_build_object('id', w.id, 'side', myside, 'camp', w.defender is null,
      'enemy', case when ev.id is not null then jsonb_build_object('name', ev.name, 'crest', ev.crest, 'treasury', ev.treasury)
                    else jsonb_build_object('name', w.camp->>'name', 'crest', w.camp->>'crest') end,
      'started_at', w.started_at, 'ends_at', w.ends_at,
      'score', jsonb_build_object('mine', my_score, 'theirs', their_score, 'my_size', greatest(3, my_size), 'their_size', greatest(3, their_size),
        'my_head', round(my_score::numeric / greatest(3, my_size), 1), 'their_head', round(their_score::numeric / greatest(3, their_size), 1)),
      'camp_rate', case when w.defender is null then round(coalesce((w.camp->>'rate')::numeric, 0) * w.defender_size, 1) else null end,
      'roster', roster, 'log', logj, 'board', board, 'me', mine));
  else
    select jsonb_build_object('id', x.id, 'camp', x.defender is null,
        'enemy', coalesce((select jsonb_build_object('name', e.name, 'crest', e.crest) from public.villages e where e.id = case when x.attacker = v then x.defender else x.attacker end),
                          jsonb_build_object('name', x.camp->>'name', 'crest', x.camp->>'crest')),
        'result', case when x.winner = 'draw' then 'draw' when (x.winner = 'attacker') = (x.attacker = v) then 'won' else 'lost' end,
        'my_head', round((case when x.attacker = v then x.attacker_score else x.defender_score end)::numeric / greatest(3, case when x.attacker = v then x.attacker_size else x.defender_size end), 1),
        'their_head', round((case when x.attacker = v then x.defender_score else x.attacker_score end)::numeric / greatest(3, case when x.attacker = v then x.defender_size else x.attacker_size end), 1),
        'loot', x.loot, 'done_at', x.done_at,
        'me', (select jsonb_build_object('raids', f.raids, 'wins', f.wins, 'points', f.points, 'coins', f.coins) from public.war_fighters f where f.war_id = x.id and f.user_id = me))
      into lastw from public.village_wars x where x.status = 'done' and (x.attacker = v or x.defender = v) and x.done_at > now() - interval '7 days' order by x.done_at desc limit 1;
    select count(*) into a_members from public.village_members where village_id = v;
    select coalesce(jsonb_agg(t order by (t->>'ok')::boolean desc, t->>'name'), '[]'::jsonb) into targets from (
      select jsonb_build_object('id', o.id, 'name', o.name, 'crest', o.crest, 'members', n.c, 'wins', o.war_wins,
        'loot', least(50000, floor(o.treasury * 0.05))::bigint,
        'ok', (q.why is null), 'why', q.why) t
      from public.villages o
      cross join lateral (select count(*)::int c from public.village_members mm where mm.village_id = o.id) n
      cross join lateral (select case
          when exists (select 1 from public.village_wars aw where aw.status = 'active' and (aw.attacker = o.id or aw.defender = o.id)) then 'At war already'
          when o.war_shield > now() then 'Resting after a war'
          when o.created_at > now() - interval '3 days' then 'Too new to attack'
          when n.c = 0 then 'Empty'
          when greatest(3, n.c) > 3 * greatest(3, a_members) then 'Too big for you'
          when greatest(3, a_members) > 3 * greatest(3, n.c) then 'Too small for you'
          else null end as why) q
      where o.id <> v) s;
    res := res || jsonb_build_object('war', null, 'last', lastw, 'targets', targets,
      'shielded', vr.war_shield > now(), 'too_new', vr.created_at > now() - interval '3 days');
  end if;
  return res;
end $$;

-- ---------- bosses: your army hits too ----------
create or replace function public.raid_hit(p_kind text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v uuid; r public.village_raids; d public.raid_boss_defs; ph jsonb; need int; cur int; e numeric;
        f record; matched boolean; dmg int; done_phase boolean := false; won boolean := false; bonus numeric; am numeric;
begin
  v := public.my_village();
  if v is null then raise exception 'Join a village first.'; end if;
  if p_kind not in ('might', 'magic') then raise exception 'Unknown attack.'; end if;
  perform public.raid_settle(v);
  select * into r from public.village_raids where village_id = v and status = 'active' for update;
  if not found then raise exception 'There is no boss to fight right now.'; end if;
  select * into d from public.raid_boss_defs where id = r.boss;
  ph := d.phases -> r.phase;
  need := (ph->>p_kind)::int * r.scale;
  cur := case when p_kind = 'might' then r.might else r.magic end;
  if cur >= need then raise exception 'That bar is full for this phase. Use the other attack.'; end if;
  insert into public.raid_energy (user_id) values (auth.uid()) on conflict (user_id) do nothing;
  perform 1 from public.raid_energy where user_id = auth.uid() for update;
  e := public.raid_courage(auth.uid());
  if e < 1 then raise exception 'Out of courage. It refills over the hour.'; end if;
  update public.raid_energy set energy = e - 1, at = now() where user_id = auth.uid();
  select * into f from public.raid_fighter(auth.uid());
  bonus := public.farmhand_bonus(auth.uid()) + public.raid_gear_bonus(auth.uid(), p_kind);
  am := 1 + 0.5 * (public.army_mult((select a.atk from public.army_pow(auth.uid()) a)) - 1);
  matched := (p_kind = 'might' and f.cls in ('fighter', 'rogue', 'ranger')) or (p_kind = 'magic' and f.cls in ('wizard', 'cleric', 'bard'));
  dmg := least(500, round((25 + 3 * (greatest(1, f.lvl) - 1)) * (case when matched then 1.5 else 1 end) * (0.9 + random() * 0.2) * (1 + bonus) * am));
  if p_kind = 'might' then r.might := least(need, r.might + dmg); else r.magic := least(need, r.magic + dmg); end if;
  insert into public.raid_hits (raid_id, user_id, actions, might, magic)
    values (r.id, auth.uid(), 1, case when p_kind = 'might' then dmg else 0 end, case when p_kind = 'magic' then dmg else 0 end)
    on conflict (raid_id, user_id) do update set actions = public.raid_hits.actions + 1,
      might = public.raid_hits.might + excluded.might, magic = public.raid_hits.magic + excluded.magic;
  if r.might >= (ph->>'might')::int * r.scale and r.magic >= (ph->>'magic')::int * r.scale then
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
  return public.raid_status() || jsonb_build_object('hit', jsonb_build_object('dmg', dmg, 'matched', matched, 'kind', p_kind, 'phase_done', done_phase, 'won', won,
    'bonus', round(((1 + bonus) * am - 1) * 100), 'army', round(am, 2)));
end $$;

-- raid_status reports the shrine's courage and the army's boss multiplier
do $do$
declare src text;
begin
  select pg_get_functiondef('public.raid_status()'::regprocedure) into src;
  if position('army_mult' in src) = 0 then
    src := replace(src, '''courage'', public.raid_courage(auth.uid()), ''courage_max'', 12, ''courage_secs'', 300,',
      '''courage'', public.raid_courage(auth.uid()), ''courage_max'', 12 + (select a.shrine from public.army_pow(auth.uid()) a), ''courage_secs'', 300, ''army'', round(1 + 0.5 * (public.army_mult((select a.atk from public.army_pow(auth.uid()) a)) - 1), 2),');
    if position('army_mult' in src) = 0 then raise exception 'raid_status did not take the army patch'; end if;
    execute src;
  end if;
end $do$;

revoke all on function public.army_num(jsonb), public.army_pow(uuid), public.army_mult(numeric), public.army_band(uuid) from public, anon, authenticated;
