-- No more treasury (Max: "get rid of treasury, people should be donating directly to building").
--
-- Every building fills toward its next level: anyone in the village gives it any amount of their own coins, and when
-- what's been given reaches the price the building rises, and the rest carries on toward the level after. A big gift
-- can raise a building several levels, as far as the Town Hall and its last level allow. The elder's priority building
-- costs 10% less (village_direct_build.sql).
--
-- A gift is a farm move ('vgive', 15-moves.js): the server takes the coins out of the farm it keeps, and
-- svc_farm_save_v4 fills the building in the same transaction. Whatever a building can't take (it was finished by
-- someone else a moment before, or the player left the village) comes back as a reward, so no coin is lost.
-- Old phones' treasury gifts and raise-it-yourself moves go the same way: a gift fills the priority building first.
-- What was in each treasury is poured into its buildings once, below. War loot now comes out of the losing village's
-- unfinished buildings and goes into the winner's.

alter table public.village_buildings add column if not exists progress bigint not null default 0 check (progress >= 0);

-- fill one building with p_amount coins, raising it as far as they reach; returns what it couldn't take
create or replace function public.village_fill(p_village uuid, p_building text, p_amount bigint, p_user uuid default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare d public.village_building_defs; lv int; pr bigint; hall int; prio text; cost bigint; left_ bigint := greatest(0, coalesce(p_amount, 0));
        raised boolean := false; o record;
begin
  select * into d from public.village_building_defs where id = p_building;
  if not found then return left_; end if;
  select priority into prio from public.villages where id = p_village for update;
  if not found then return left_; end if;
  insert into public.village_buildings (village_id, building, level, progress) values (p_village, p_building, 0, 0)
    on conflict (village_id, building) do nothing;
  select level, progress into lv, pr from public.village_buildings where village_id = p_village and building = p_building for update;
  loop
    hall := coalesce((select level from public.village_buildings where village_id = p_village and building = 'hall'), 0);
    if p_building = 'hall' then hall := lv + 1; end if;
    if lv >= d.max_level or lv >= hall then exit; end if;
    cost := round(d.base_cost * power(d.growth, lv));
    if p_building = prio then cost := round(cost * 0.9); end if;
    if pr + left_ < cost then pr := pr + left_; left_ := 0; exit; end if;
    left_ := left_ - (cost - pr); pr := 0; lv := lv + 1; raised := true;
    insert into public.village_log (village_id, user_id, kind, body, amount) values (p_village, p_user, 'build', d.n || ' to level ' || lv, 0);
  end loop;
  update public.village_buildings set level = lv, progress = pr where village_id = p_village and building = p_building;
  if raised and p_building = 'hall' then   -- a taller hall frees buildings that were full and waiting on it
    for o in select building from public.village_buildings where village_id = p_village and building <> 'hall' and progress > 0 loop
      perform public.village_fill(p_village, o.building, 0, p_user);
    end loop;
  end if;
  return left_;
end $$;
revoke all on function public.village_fill(uuid, text, bigint, uuid) from public, anon, authenticated;

-- coins for the village as a whole (an old phone's gift, war loot, an old treasury): the priority building first,
-- then the rest in the order they're listed; returns what nothing could take
create or replace function public.village_pour(p_village uuid, p_amount bigint, p_user uuid default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare left_ bigint := greatest(0, coalesce(p_amount, 0)); prio text; b record;
begin
  select priority into prio from public.villages where id = p_village;
  if prio is not null then left_ := public.village_fill(p_village, prio, left_, p_user); end if;
  for b in select id from public.village_building_defs order by (id = 'hall') desc, sort loop
    exit when left_ <= 0;
    left_ := public.village_fill(p_village, b.id, left_, p_user);
  end loop;
  return left_;
end $$;
revoke all on function public.village_pour(uuid, bigint, uuid) from public, anon, authenticated;

-- what a village has given toward buildings it hasn't finished yet (what a war can take)
create or replace function public.village_pot(p_village uuid) returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(sum(progress), 0)::bigint from public.village_buildings where village_id = p_village
$$;
revoke all on function public.village_pot(uuid) from public, anon;
grant execute on function public.village_pot(uuid) to authenticated, service_role;

-- the farm save, plus the gifts to buildings made in it: p_vgives = [{ b: building, c: coins given }]
create or replace function public.svc_farm_save_v4(p_user uuid, p_v integer, p_state jsonb, p_hash text, p_last bigint, p_seqs jsonb,
  p_build text, p_origin text, p_grants bigint[], p_gift bigint, p_summary jsonb, p_device text, p_value bigint, p_hires jsonb, p_vgives jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare nv int; vill uuid; x record; left_ bigint; back bigint := 0; nm text;
begin
  nv := public.svc_farm_save(p_user, p_v, p_state, p_hash, p_last, p_seqs, p_build, p_origin, p_grants, 0, p_summary, p_device, p_value, p_hires);
  if coalesce(nv, 0) = 0 then return 0; end if;
  select village_id into vill from public.village_members where user_id = p_user;
  if coalesce(p_gift, 0) > 0 then   -- an old phone giving to the treasury: it goes to the buildings instead
    if vill is null then back := back + p_gift;
    else
      left_ := public.village_pour(vill, p_gift, p_user);
      update public.village_members set contributed = contributed + (p_gift - left_) where user_id = p_user;
      insert into public.village_log (village_id, user_id, kind, body, amount) values (vill, p_user, 'donate', 'the village', p_gift - left_);
      back := back + left_;
    end if;
  end if;
  if jsonb_typeof(p_vgives) = 'array' then
    for x in select * from jsonb_to_recordset(p_vgives) as r(b text, c bigint) loop
      continue when coalesce(x.c, 0) <= 0;
      if vill is null then back := back + x.c; continue; end if;
      left_ := public.village_fill(vill, x.b, x.c, p_user);
      if left_ < x.c then
        select n into nm from public.village_building_defs where id = x.b;
        update public.village_members set contributed = contributed + (x.c - left_) where user_id = p_user;
        insert into public.village_log (village_id, user_id, kind, body, amount) values (vill, p_user, 'donate', coalesce(nm, 'the village'), x.c - left_);
      end if;
      back := back + left_;
    end loop;
  end if;
  if back > 0 then   -- what no building could take comes home as a reward
    insert into public.farm_grants (user_id, kind, coins, xp, ref) values (p_user, 'vrefund', back, 0, 'village');
  end if;
  return nv;
end $$;
revoke all on function public.svc_farm_save_v4(uuid, integer, jsonb, text, bigint, jsonb, text, text, bigint[], bigint, jsonb, text, bigint, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.svc_farm_save_v4(uuid, integer, jsonb, text, bigint, jsonb, text, text, bigint[], bigint, jsonb, text, bigint, jsonb, jsonb) to service_role;

-- the elders' treasury button is gone
create or replace function public.upgrade_village_building(p_building text)
returns integer language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'There is no treasury now: tap the building and give to it.';
end $$;

-- setting the priority can finish a building that was nearly there (its price just dropped 10%); the board says
-- what the elder chose (it used to be logged as a promotion, which told everyone the elder "became an elder")
create or replace function public.set_village_priority(p_building text)
returns text language plpgsql security definer set search_path = '' as $$
declare v uuid; nm text;
begin
  v := public.my_village();
  if v is null then raise exception 'Join a village first.'; end if;
  if (select role from public.village_members where user_id = auth.uid()) <> 'elder' then raise exception 'Only elders set the priority.'; end if;
  if p_building is not null then
    select n into nm from public.village_building_defs where id = p_building;
    if nm is null then raise exception 'Unknown building.'; end if;
  end if;
  update public.villages set priority = p_building where id = v;
  if p_building is not null then
    insert into public.village_log (village_id, user_id, kind, body, amount)
      values (v, auth.uid(), 'promote', 'made the ' || nm || ' the priority: 10% off', 0);
    perform public.village_fill(v, p_building, 0, auth.uid());
  end if;
  return p_building;
end $$;

create or replace function public.on_village_log()
returns trigger language plpgsql security definer set search_path = '' as $$
declare who text := coalesce(public.player_name(new.user_id), 'The village');
begin
  if new.kind = 'join' then perform public.notify_village(new.village_id, new.user_id, 'village', '🏡', who || ' moved into the village', '{"to":"village"}');
  elsif new.kind = 'leave' then perform public.notify_village(new.village_id, new.user_id, 'village', '👋', who || ' moved away', '{"to":"village"}');
  elsif new.kind = 'build' then perform public.notify_village(new.village_id, new.user_id, 'village', '🏗️', who || ' raised the ' || new.body, '{"to":"village"}');
  elsif new.kind = 'donate' then perform public.notify_village(new.village_id, new.user_id, 'village', '🪙', who || ' gave ' || to_char(new.amount, 'FM999,999,999') || ' coins to ' || case when new.body like 'the %' then new.body else 'the ' || new.body end, '{"to":"village"}');
  elsif new.kind = 'promote' and new.body like '%priority%' then perform public.notify_village(new.village_id, null, 'village', '🚩', who || ' ' || new.body, '{"to":"village"}');
  elsif new.kind = 'promote' then perform public.notify_village(new.village_id, null, 'village', '⭐', who || ' became an elder', '{"to":"village"}');
  end if;
  return null;
end $$;

-- war loot: 5% of what the loser has given toward unfinished buildings (at most 50,000), taken evenly from them and
-- poured into the winner's buildings, priority first
do $$
declare d text;
begin
  select pg_get_functiondef('public.war_settle(bigint)'::regprocedure) into d;
  if position('village_pot' in d) = 0 then
    d := replace(d, $x$    select treasury into tr from public.villages where id = loser for update;
    lt := least(50000, floor(coalesce(tr, 0) * 0.05))::bigint;
    if lt > 0 then
      update public.villages set treasury = treasury - lt where id = loser;
      update public.villages set treasury = treasury + lt where id = winv;
    end if;$x$, $x$    perform 1 from public.villages where id = loser for update;
    tr := public.village_pot(loser);
    lt := least(50000, floor(coalesce(tr, 0) * 0.05))::bigint;
    if lt > 0 then
      update public.village_buildings set progress = progress - floor(progress::numeric * lt / tr)::bigint where village_id = loser and progress > 0;
      perform public.village_pour(winv, lt, null);
    end if;$x$);
    d := replace(d, $x$' %s coins taken for the treasury.'$x$, $x$' %s coins taken for your buildings.'$x$);
    if position('village_pot' in d) = 0 then raise exception 'war_settle did not match'; end if;
    execute d;
  end if;
  select pg_get_functiondef('public.war_status()'::regprocedure) into d;
  if position('village_pot' in d) = 0 then
    d := replace(d, $x$least(50000, floor(o.treasury * 0.05))::bigint$x$, $x$least(50000, floor(public.village_pot(o.id) * 0.05))::bigint$x$);
    d := replace(d, $x$'treasury', vr.treasury$x$, $x$'treasury', public.village_pot(vr.id)$x$);
    d := replace(d, $x$'treasury', ev.treasury$x$, $x$'treasury', public.village_pot(ev.id)$x$);
    if position('village_pot' in d) = 0 then raise exception 'war_status did not match'; end if;
    execute d;
  end if;
end $$;

-- what was in each treasury goes into its buildings, once (the column stays, always 0, so old readers don't break)
do $$
declare v record; left_ bigint;
begin
  for v in select id, treasury from public.villages where treasury > 0 for update loop
    left_ := public.village_pour(v.id, v.treasury, null);
    update public.villages set treasury = 0 where id = v.id;
  end loop;
end $$;
