-- Changes to The day now reach upcoming Sundays too (not just Sundays nobody has opened).
-- Each Sunday's task remembers which template row it came from; editing, adding or removing a
-- template row does the same on upcoming Sundays. Items already checked off are left alone.
alter table sunday_tasks add column if not exists template_id bigint;

create or replace function sunday_ensure_tasks(p_plan text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not can_use_sunday() then raise exception 'No access'; end if;
  if not exists (select 1 from sunday_plans where id = p_plan) then return; end if;
  perform pg_advisory_xact_lock(hashtext('sunday_tasks:' || p_plan));
  if exists (select 1 from sunday_tasks where plan_id = p_plan) then return; end if;
  insert into sunday_tasks (plan_id, at, name, note, sort, auto, guide_id, template_id)
  select p_plan, at, name, note, sort, auto, guide_id, id from sunday_tasks where plan_id is null order by at nulls last, sort, id;
end $$;

create or replace function sunday_template_flow() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_today date := (now() at time zone 'America/Chicago')::date;
begin
  if tg_op = 'INSERT' then
    if new.plan_id is not null then return null; end if;
    insert into sunday_tasks (plan_id, at, name, note, sort, auto, guide_id, template_id)
    select p.id, new.at, new.name, new.note, new.sort, new.auto, new.guide_id, new.id
      from sunday_plans p
     where p.day >= v_today and exists (select 1 from sunday_tasks t where t.plan_id = p.id);
  elsif tg_op = 'UPDATE' then
    if new.plan_id is not null then return null; end if;
    update sunday_tasks t set at = new.at, name = new.name, note = new.note, sort = new.sort, auto = new.auto, guide_id = new.guide_id
      from sunday_plans p
     where t.template_id = new.id and p.id = t.plan_id and p.day >= v_today and not t.done;
  else
    if old.plan_id is not null then return null; end if;
    delete from sunday_tasks t using sunday_plans p
     where t.template_id = old.id and p.id = t.plan_id and p.day >= v_today and not t.done;
  end if;
  return null;
end $$;
revoke execute on function sunday_template_flow() from public, anon, authenticated;

drop trigger if exists sunday_template_flow on sunday_tasks;
create trigger sunday_template_flow after insert or update or delete on sunday_tasks
  for each row when (pg_trigger_depth() < 1) execute function sunday_template_flow();

-- Upcoming Sundays that nobody has started (nothing checked off or assigned) start over from The day.
delete from sunday_tasks t using sunday_plans p
 where p.id = t.plan_id and p.day >= (now() at time zone 'America/Chicago')::date
   and not exists (select 1 from sunday_tasks x where x.plan_id = p.id and (x.done or cardinality(x.assignees) > 0));
insert into sunday_tasks (plan_id, at, name, note, sort, auto, guide_id, template_id)
select p.id, t.at, t.name, t.note, t.sort, t.auto, t.guide_id, t.id
  from sunday_plans p cross join sunday_tasks t
 where t.plan_id is null and p.day >= (now() at time zone 'America/Chicago')::date
   and not exists (select 1 from sunday_tasks x where x.plan_id = p.id);
