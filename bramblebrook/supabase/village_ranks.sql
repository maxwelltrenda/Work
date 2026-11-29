-- Village ranks (Jarldoms' hird roles): elder, captain, warden, member.
--   elder:   everything: the treasury, buildings, wars, bosses, ranks up to elder, removing anyone below elder
--   captain: declares wars and summons bosses; makes members wardens (and back); removes wardens and members
--   warden:  summons bosses
--   member:  fights, gives and chats
-- The rank lives in its own column; role stays 'elder'/'member' for everything that already reads it, and a trigger
-- keeps the two in step whichever one changes.
alter table public.village_members add column if not exists rank text not null default 'member';
do $do$ begin
  if not exists (select 1 from pg_constraint where conname = 'village_members_rank_check') then
    alter table public.village_members add constraint village_members_rank_check check (rank in ('elder', 'captain', 'warden', 'member'));
  end if;
end $do$;
update public.village_members set rank = 'elder' where role = 'elder' and rank <> 'elder';

create or replace function public.village_rank_sync() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.role = 'elder' then new.rank := 'elder'; elsif new.rank = 'elder' then new.role := 'elder'; end if;
  elsif new.rank is distinct from old.rank then
    new.role := case when new.rank = 'elder' then 'elder' else 'member' end;
  elsif new.role is distinct from old.role then
    new.rank := case when new.role = 'elder' then 'elder' when old.rank = 'elder' then 'member' else old.rank end;
  end if;
  return new;
end $$;
do $do$ begin
  if not exists (select 1 from pg_trigger where tgname = 'village_rank_sync') then
    create trigger village_rank_sync before insert or update on public.village_members for each row execute function public.village_rank_sync();
  end if;
end $do$;

create or replace function public.rank_level(p text) returns int
language sql immutable set search_path = '' as $$ select case p when 'elder' then 4 when 'captain' then 3 when 'warden' then 2 else 1 end $$;
create or replace function public.rank_name(p text) returns text
language sql immutable set search_path = '' as $$ select case p when 'elder' then 'an elder' when 'captain' then 'a captain' when 'warden' then 'a warden' else 'a member' end $$;

-- move someone up or down: only ever to below your own rank (elders may make elders)
create or replace function public.set_village_rank(p_user uuid, p_rank text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); v uuid; mine text; theirs text;
begin
  if me is null then raise exception 'Sign in first'; end if;
  if p_rank not in ('elder', 'captain', 'warden', 'member') then raise exception 'Unknown rank.'; end if;
  v := public.my_village();
  if v is null then raise exception 'Join a village first.'; end if;
  if p_user = me then raise exception 'Ask someone above you to change your rank.'; end if;
  select rank into mine from public.village_members where user_id = me;
  select rank into theirs from public.village_members where user_id = p_user and village_id = v;
  if theirs is null then raise exception 'They aren''t in your village.'; end if;
  if public.rank_level(mine) < 3 then raise exception 'Only elders and captains can change ranks.'; end if;
  if public.rank_level(theirs) >= public.rank_level(mine) then raise exception 'You can only change the rank of someone below you.'; end if;
  if public.rank_level(p_rank) >= public.rank_level(mine) and mine <> 'elder' then raise exception 'You can only make someone a rank below your own.'; end if;
  if theirs = p_rank then return; end if;
  update public.village_members set rank = p_rank where user_id = p_user and village_id = v;
  insert into public.village_log (village_id, user_id, kind, body) values (v, p_user, 'rank', 'became ' || public.rank_name(p_rank));
  perform public.notify_village(v, me, 'village', '🎖️', format('%s made %s %s.', public.player_name(me), public.player_name(p_user), replace(public.rank_name(p_rank), 'a member', 'a member again')), jsonb_build_object('to', 'village'));
end $$;

-- send someone away: anyone below you, if you're a captain or an elder
create or replace function public.remove_village_member(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); v uuid; mine text; theirs text;
begin
  if me is null then raise exception 'Sign in first'; end if;
  v := public.my_village();
  if v is null then raise exception 'Join a village first.'; end if;
  if p_user = me then raise exception 'To leave, move out instead.'; end if;
  select rank into mine from public.village_members where user_id = me;
  select rank into theirs from public.village_members where user_id = p_user and village_id = v;
  if theirs is null then raise exception 'They aren''t in your village.'; end if;
  if public.rank_level(mine) < 3 then raise exception 'Only elders and captains can send someone away.'; end if;
  if public.rank_level(theirs) >= public.rank_level(mine) then raise exception 'You can only send away someone below you.'; end if;
  delete from public.village_members where user_id = p_user and village_id = v;
  insert into public.village_log (village_id, user_id, kind, body) values (v, p_user, 'leave', 'was sent away');
  perform public.notify_village(v, me, 'village', '🚪', format('%s sent %s away from the village.', public.player_name(me), public.player_name(p_user)), jsonb_build_object('to', 'village'));
  insert into public.notifications (user_id, kind, icon, body, link, actor)
    values (p_user, 'village', '🚪', format('%s sent you away from %s. You can join another village, or start your own.', public.player_name(me), (select name from public.villages where id = v)), jsonb_build_object('to', 'village'), me);
end $$;

-- an elder hands the village to someone else and steps down to captain
create or replace function public.hand_over_village(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); v uuid;
begin
  if me is null then raise exception 'Sign in first'; end if;
  v := public.my_village();
  if v is null then raise exception 'Join a village first.'; end if;
  if (select rank from public.village_members where user_id = me) <> 'elder' then raise exception 'Only an elder can hand the village over.'; end if;
  if p_user = me or not exists (select 1 from public.village_members where user_id = p_user and village_id = v) then raise exception 'Pick someone else in your village.'; end if;
  update public.village_members set rank = 'elder' where user_id = p_user and village_id = v;
  update public.village_members set rank = 'captain' where user_id = me;
  insert into public.village_log (village_id, user_id, kind, body) values (v, p_user, 'rank', 'was handed the village');
  perform public.notify_village(v, me, 'village', '👑', format('%s handed the village to %s and stepped down to captain.', public.player_name(me), public.player_name(p_user)), jsonb_build_object('to', 'village'));
end $$;

-- captains and wardens summon bosses; captains declare wars
do $do$
declare src text;
begin
  select pg_get_functiondef('public.start_raid(text)'::regprocedure) into src;
  if position('rank_level' in src) = 0 then
    src := replace(src, 'if (select role from public.village_members where user_id = auth.uid()) <> ''elder'' then raise exception ''Only elders can summon a boss.''; end if;',
      'if public.rank_level((select rank from public.village_members where user_id = auth.uid())) < 2 then raise exception ''Only elders, captains and wardens can summon a boss.''; end if;');
    if position('rank_level' in src) = 0 then raise exception 'start_raid did not take the rank patch'; end if;
    execute src;
  end if;
  select pg_get_functiondef('public.war_declare(uuid)'::regprocedure) into src;
  if position('rank_level' in src) = 0 then
    src := replace(src, 'if (select role from public.village_members where user_id = me) <> ''elder'' then raise exception ''Only elders can declare war.''; end if;',
      'if public.rank_level((select rank from public.village_members where user_id = me)) < 3 then raise exception ''Only elders and captains can declare war.''; end if;');
    if position('rank_level' in src) = 0 then raise exception 'war_declare did not take the rank patch'; end if;
    execute src;
  end if;
end $do$;

revoke all on function public.village_rank_sync(), public.rank_level(text), public.rank_name(text) from public, anon, authenticated;
revoke all on function public.set_village_rank(uuid, text), public.remove_village_member(uuid), public.hand_over_village(uuid) from public, anon;
grant execute on function public.set_village_rank(uuid, text), public.remove_village_member(uuid), public.hand_over_village(uuid) to authenticated;

-- the Claude connector plays the new rank actions too
do $do$
declare src text;
begin
  select pg_get_functiondef('public.svc_act(uuid, text, jsonb)'::regprocedure) into src;
  if position('set_village_rank' in src) = 0 then
    src := replace(src, '    when ''promote_village_member'' then perform public.promote_village_member((p_args->>''p_user'')::uuid);',
      '    when ''promote_village_member'' then perform public.promote_village_member((p_args->>''p_user'')::uuid);
    when ''set_village_rank'' then perform public.set_village_rank((p_args->>''p_user'')::uuid, p_args->>''p_rank'');
    when ''remove_village_member'' then perform public.remove_village_member((p_args->>''p_user'')::uuid);
    when ''hand_over_village'' then perform public.hand_over_village((p_args->>''p_user'')::uuid);');
    if position('set_village_rank' in src) = 0 then raise exception 'svc_act did not take the rank patch'; end if;
    execute src;
  end if;
end $do$;
