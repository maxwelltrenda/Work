-- Sunday Team: keep a lasting record of past Sundays and messages.
--  * Past Sundays (schedule, run of the day, team chat) can't be changed or deleted.
--  * Direct messages and team chat can't be deleted, and survive a profile being removed
--    (names are saved on each message).
--  * Admins can review every direct message (the Messages page says so).

-- Direct messages keep both names, so they stay readable if a profile is removed.
alter table sunday_dms add column if not exists from_name text;
alter table sunday_dms add column if not exists to_name text;
update sunday_dms d set from_name = coalesce(d.from_name, (select name from team_members where id = d.from_id)),
                        to_name = coalesce(d.to_name, (select name from team_members where id = d.to_id));
alter table sunday_dms alter column from_id drop not null, alter column to_id drop not null;
alter table sunday_dms drop constraint if exists sunday_dms_from_id_fkey, drop constraint if exists sunday_dms_to_id_fkey;
alter table sunday_dms add constraint sunday_dms_from_id_fkey foreign key (from_id) references team_members(id) on delete set null,
                       add constraint sunday_dms_to_id_fkey foreign key (to_id) references team_members(id) on delete set null;

create or replace function sunday_dms_names() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.from_name := coalesce(new.from_name, (select name from team_members where id = new.from_id));
  new.to_name := coalesce(new.to_name, (select name from team_members where id = new.to_id));
  return new;
end $$;
drop trigger if exists sunday_dms_names on sunday_dms;
create trigger sunday_dms_names before insert on sunday_dms for each row execute function sunday_dms_names();

-- A Sunday can't be deleted while it has records.
alter table sunday_messages drop constraint if exists sunday_messages_plan_id_fkey;
alter table sunday_messages add constraint sunday_messages_plan_id_fkey foreign key (plan_id) references sunday_plans(id) on delete restrict;
alter table sunday_roster drop constraint if exists sunday_roster_plan_id_fkey;
alter table sunday_roster add constraint sunday_roster_plan_id_fkey foreign key (plan_id) references sunday_plans(id) on delete restrict;
alter table sunday_tasks drop constraint if exists sunday_tasks_plan_id_fkey;
alter table sunday_tasks add constraint sunday_tasks_plan_id_fkey foreign key (plan_id) references sunday_plans(id) on delete restrict;

-- Messages are never deleted.
create or replace function sunday_keep_forever() returns trigger
language plpgsql as $$
begin
  raise exception 'Sunday messages are kept for the record and can''t be deleted';
end $$;
drop trigger if exists sunday_messages_keep on sunday_messages;
create trigger sunday_messages_keep before delete on sunday_messages for each row execute function sunday_keep_forever();
drop trigger if exists sunday_dms_keep on sunday_dms;
create trigger sunday_dms_keep before delete on sunday_dms for each row execute function sunday_keep_forever();
-- Message text can't be changed after it's sent (read marks and Slack links still can).
create or replace function sunday_body_fixed() returns trigger
language plpgsql as $$
begin
  if new.body is distinct from old.body then raise exception 'Sent messages can''t be changed'; end if;
  return new;
end $$;
drop trigger if exists sunday_messages_body on sunday_messages;
create trigger sunday_messages_body before update on sunday_messages for each row execute function sunday_body_fixed();
drop trigger if exists sunday_dms_body on sunday_dms;
create trigger sunday_dms_body before update on sunday_dms for each row execute function sunday_body_fixed();

-- Past Sundays are locked: their schedule and run of the day stay as they were.
create or replace function sunday_past_locked() returns trigger
language plpgsql set search_path = public as $$
declare v_plan text := coalesce(old.plan_id, new.plan_id);
begin
  if v_plan is not null and exists (select 1 from sunday_plans where id = v_plan
       and day < (now() at time zone 'America/Chicago')::date) then
    raise exception 'That Sunday is over. Its record can''t be changed.';
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists sunday_roster_past on sunday_roster;
create trigger sunday_roster_past before update or delete on sunday_roster for each row execute function sunday_past_locked();
drop trigger if exists sunday_tasks_past on sunday_tasks;
create trigger sunday_tasks_past before update or delete on sunday_tasks for each row execute function sunday_past_locked();

-- Admins can review every direct message.
drop policy if exists sunday_dms_admin on sunday_dms;
create policy sunday_dms_admin on sunday_dms for select to authenticated using (is_team_admin());
