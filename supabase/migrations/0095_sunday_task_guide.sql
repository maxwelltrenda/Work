-- A Sunday task can point to a guide: a "Guide" button on the schedule opens it.
alter table sunday_tasks add column if not exists guide_id bigint references sunday_guides(id) on delete set null;

create or replace function sunday_ensure_tasks(p_plan text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not can_use_sunday() then raise exception 'No access'; end if;
  if not exists (select 1 from sunday_plans where id = p_plan) then return; end if;
  perform pg_advisory_xact_lock(hashtext('sunday_tasks:' || p_plan));
  if exists (select 1 from sunday_tasks where plan_id = p_plan) then return; end if;
  insert into sunday_tasks (plan_id, at, name, note, sort, auto, guide_id)
  select p_plan, at, name, note, sort, auto, guide_id from sunday_tasks where plan_id is null order by at nulls last, sort, id;
end $$;

-- The 6:30 Building Check opens the Open Up guide (the run of the day and Sundays already made).
update sunday_tasks t set guide_id = 1
 where t.at = '06:30' and lower(t.name) = 'building check'
   and (t.plan_id is null or t.plan_id in (select id from sunday_plans where day >= (now() at time zone 'America/Chicago')::date))
   and exists (select 1 from sunday_guides where id = 1);
