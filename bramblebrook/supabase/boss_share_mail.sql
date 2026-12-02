-- The village boss share needs no button (Max: "should not exist. Should be automatically sent to mailbox and any
-- gear drops should go to village chat saying who got gear"). The game collects the share by itself and files it in
-- the mailbox (79-raids.js, 15-moves.js); here, a share with battle gear in it is posted to the village: a 'found' line
-- whose body is gear:<item id>|<boss name> (the game turns the id into the gear's name), and a notice to everyone.

do $$
declare d text;
begin
  select pg_get_functiondef('public.claim_raid_reward()'::regprocedure) into d;
  if position('''gear:''' in d) = 0 then
    d := replace(d, $x$      if piece is not null then items := items || jsonb_build_object(piece, 1); end if;$x$,
      $x$      if piece is not null then
        items := items || jsonb_build_object(piece, 1);
        if v is not null then
          insert into public.village_log (village_id, user_id, kind, body, amount)
            values (v, auth.uid(), 'found', left('gear:' || piece || '|' || coalesce(rw->>'boss_name', 'the boss'), 280), 0);
        end if;
      end if;$x$);
    if position('''gear:''' in d) = 0 then raise exception 'claim_raid_reward did not match'; end if;
    execute d;
  end if;
end $$;

create or replace function public.on_village_log()
returns trigger language plpgsql security definer set search_path = '' as $$
declare who text := coalesce(public.player_name(new.user_id), 'The village');
begin
  if new.kind = 'join' then perform public.notify_village(new.village_id, new.user_id, 'village', '🏡', who || ' moved into the village', '{"to":"village"}');
  elsif new.kind = 'leave' then perform public.notify_village(new.village_id, new.user_id, 'village', '👋', who || ' moved away', '{"to":"village"}');
  elsif new.kind = 'build' then perform public.notify_village(new.village_id, new.user_id, 'village', '🏗️', who || ' raised the ' || new.body, '{"to":"village"}');
  elsif new.kind = 'donate' then perform public.notify_village(new.village_id, new.user_id, 'village', '🪙', who || ' gave ' || to_char(new.amount, 'FM999,999,999') || ' coins to ' || case when new.body like 'the %' then new.body else 'the ' || new.body end, '{"to":"village"}');
  elsif new.kind = 'found' and new.body like 'gear:%' then perform public.notify_village(new.village_id, new.user_id, 'village', '🎁', who || ' got battle gear from ' || split_part(new.body, '|', 2) || '!', '{"to":"village"}');
  elsif new.kind = 'promote' and new.body like '%priority%' then perform public.notify_village(new.village_id, null, 'village', '🚩', who || ' ' || new.body, '{"to":"village"}');
  elsif new.kind = 'promote' then perform public.notify_village(new.village_id, null, 'village', '⭐', who || ' became an elder', '{"to":"village"}');
  end if;
  return null;
end $$;
