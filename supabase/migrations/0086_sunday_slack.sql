-- Sunday Team ⇄ Slack: the team chat and one Slack channel mirror each other.
--  * App → Slack: every message posted in the app goes to the channel (as the person's name).
--  * Slack → App: messages in the channel land in this Sunday's team chat (and send its alerts).
-- The Slack keys live only as Edge Function secrets (SLACK_BOT_TOKEN, SLACK_SIGNING_SECRET).

alter table sunday_config add column if not exists slack_channel text
  check (slack_channel is null or slack_channel ~ '^[CG][A-Z0-9]{6,20}$');
alter table sunday_messages add column if not exists source text not null default 'app' check (source in ('app', 'slack'));
alter table sunday_messages add column if not exists slack_ts text;
create unique index if not exists sunday_messages_slack_ts on sunday_messages (slack_ts) where slack_ts is not null;

-- App messages: hand them to the slack-post function (it does nothing until Slack is set up).
create or replace function sunday_messages_to_slack() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  if new.source = 'app' and (select slack_channel from sunday_config where id = 1) is not null then
    perform net.http_post(url := 'https://cwuzlpgicxymezvghqgn.supabase.co/functions/v1/slack-post',
      body := jsonb_build_object('id', new.id), headers := '{"Content-Type": "application/json"}'::jsonb);
  end if;
  return new;
end $$;
drop trigger if exists sunday_messages_slack on sunday_messages;
create trigger sunday_messages_slack after insert on sunday_messages for each row execute function sunday_messages_to_slack();

-- Slack messages come in through the slack-events function (service role), into the Sunday whose chat is open.
create or replace function sunday_from_slack(p_ts text, p_name text, p_body text) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_plan text;
  v_id bigint;
  v_body text := left(btrim(coalesce(p_body, '')), 2000);
  v_name text := left(coalesce(nullif(btrim(p_name), ''), 'Slack'), 80);
begin
  if v_body = '' or p_ts is null then return null; end if;
  select id into v_plan from sunday_plans
   where day >= (now() at time zone 'America/Chicago')::date order by day limit 1;
  if v_plan is null then return null; end if;
  insert into sunday_messages (plan_id, kind, body, author_id, author_name, source, slack_ts)
  values (v_plan, 'chat', v_body, null, v_name, 'slack', p_ts)
  on conflict (slack_ts) where slack_ts is not null do nothing
  returning id into v_id;
  if v_id is not null then
    perform sunday_notify(v_plan, split_part(v_name, ' ', 1) || ' · Sunday team chat (Slack)', v_body, '#/sunchat', null);
  end if;
  return v_id;
end $$;
revoke execute on function sunday_from_slack(text, text, text) from public, anon, authenticated;

-- Leads/admins pick the channel in the app (Schedule page).
create or replace function sunday_set_slack(p_channel text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_sunday_staff() then raise exception 'Only leads and admins can change this'; end if;
  update sunday_config set slack_channel = nullif(upper(btrim(coalesce(p_channel, ''))), '') where id = 1;
end $$;
revoke execute on function sunday_set_slack(text) from public, anon;
grant execute on function sunday_set_slack(text) to authenticated;
