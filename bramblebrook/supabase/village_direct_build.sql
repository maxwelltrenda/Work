-- Raising village buildings yourself (Max: "people should be able to upgrade buildings directly ... similar to how
-- buying farmhands is", and "elder choosing one to give a small discount to upgrade, that way there's incentive to do
-- what the elder is asking").
--
-- Anyone in a village can raise a building with their own coins. It's a farm move ('vbuild', 15-moves.js), so the
-- coins come out of the farm the server keeps: the sync replays the move with the village's real levels and price
-- (farm.ts passes them in), and svc_farm_save_v3 raises the building in the same transaction that saves the farm.
-- If someone raised it first, the save stops and the sync starts again from the new level.
-- An elder can name one building the village's priority: raising it yourself costs 10% less.

alter table public.villages add column if not exists priority text references public.village_building_defs (id);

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
      values (v, auth.uid(), 'promote', 'made the ' || nm || ' the priority: 10% off to raise it', 0);
  end if;
  return p_building;
end $$;
revoke all on function public.set_village_priority(text) from public, anon;
grant execute on function public.set_village_priority(text) to authenticated, service_role;

-- the farm save, plus the buildings raised in it: p_vbuilds = [{ b: building, lv: the level it becomes, c: coins paid }]
create or replace function public.svc_farm_save_v3(p_user uuid, p_v integer, p_state jsonb, p_hash text, p_last bigint, p_seqs jsonb,
  p_build text, p_origin text, p_grants bigint[], p_gift bigint, p_summary jsonb, p_device text, p_value bigint, p_hires jsonb, p_vbuilds jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare nv int; vill uuid; x record; d public.village_building_defs; lv int; hall int; pr text; price bigint;
begin
  nv := public.svc_farm_save(p_user, p_v, p_state, p_hash, p_last, p_seqs, p_build, p_origin, p_grants, p_gift, p_summary, p_device, p_value, p_hires);
  if coalesce(nv, 0) = 0 then return 0; end if;
  if jsonb_typeof(p_vbuilds) = 'array' and jsonb_array_length(p_vbuilds) > 0 then
    select village_id into vill from public.village_members where user_id = p_user;
    if vill is null then raise exception 'farm_no_village'; end if;
    select priority into pr from public.villages where id = vill for update;
    for x in select * from jsonb_to_recordset(p_vbuilds) as r(b text, lv int, c bigint) loop
      select * into d from public.village_building_defs where id = x.b;
      if not found then raise exception 'farm_vbuild_bad'; end if;
      select level into lv from public.village_buildings where village_id = vill and building = x.b;
      lv := coalesce(lv, 0);
      select level into hall from public.village_buildings where village_id = vill and building = 'hall';
      hall := coalesce(hall, 0);
      if x.lv is distinct from lv + 1 or lv >= d.max_level or (x.b <> 'hall' and lv >= hall) then raise exception 'farm_vbuild_moved'; end if;
      price := round(d.base_cost * power(d.growth, lv));
      if x.b = pr then price := round(price * 0.9); end if;
      -- the rules priced it in floating point, this in exact numbers: they may differ by a coin at the very top
      if x.c is null or abs(x.c - price) > greatest(1, price / 1000000) then raise exception 'farm_vbuild_moved'; end if;
      insert into public.village_buildings (village_id, building, level) values (vill, x.b, lv + 1)
        on conflict (village_id, building) do update set level = excluded.level;
      update public.village_members set contributed = contributed + x.c where user_id = p_user;
      insert into public.village_log (village_id, user_id, kind, body, amount) values (vill, p_user, 'build', d.n || ' to level ' || (lv + 1), x.c);
    end loop;
  end if;
  return nv;
end $$;
revoke all on function public.svc_farm_save_v3(uuid, integer, jsonb, text, bigint, jsonb, text, text, bigint[], bigint, jsonb, text, bigint, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.svc_farm_save_v3(uuid, integer, jsonb, text, bigint, jsonb, text, text, bigint[], bigint, jsonb, text, bigint, jsonb, jsonb) to service_role;

-- the Claude connector's actions (svc_act): add set_village_priority beside upgrade_village_building
do $$
declare d text;
begin
  select pg_get_functiondef('public.svc_act(uuid, text, jsonb)'::regprocedure) into d;
  if position('set_village_priority' in d) = 0 then
    d := replace(d, $x$    when 'upgrade_village_building' then$x$,
      $x$    when 'set_village_priority' then r := to_jsonb(public.set_village_priority(nullif(p_args->>'p_building', '')));
    when 'upgrade_village_building' then$x$);
    execute d;
  end if;
end $$;
