-- Some items on the Sunday run of the day (PSP, All worship, All lunch) check
-- themselves off when their time passes. Runs with the reminders every 10 minutes.
alter table sunday_tasks add column if not exists auto boolean not null default false;

update sunday_tasks set auto = true where lower(name) in ('psp', 'all worship', 'all lunch');

create or replace function sunday_ensure_tasks(p_plan text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not can_use_sunday() then raise exception 'No access'; end if;
  if not exists (select 1 from sunday_plans where id = p_plan) then return; end if;
  perform pg_advisory_xact_lock(hashtext('sunday_tasks:' || p_plan));
  if exists (select 1 from sunday_tasks where plan_id = p_plan) then return; end if;
  insert into sunday_tasks (plan_id, at, name, note, sort, auto)
  select p_plan, at, name, note, sort, auto from sunday_tasks where plan_id is null order by at nulls last, sort, id;
end $$;

create or replace function sunday_auto_done() returns void
language sql security definer set search_path = public as $$
  update sunday_tasks t set done = true, done_by = null, done_at = now()
    from sunday_plans p
   where p.id = t.plan_id and t.auto and not t.done and t.at is not null
     and p.day = (now() at time zone 'America/Chicago')::date
     and t.at <= (now() at time zone 'America/Chicago')::time
$$;
revoke execute on function sunday_auto_done() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'sunday-auto-done';
select cron.schedule('sunday-auto-done', '*/5 * * * *', 'select public.sunday_auto_done()');
