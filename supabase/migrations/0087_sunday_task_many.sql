-- Sunday Team: a task can have more than one person on it.
-- assigned_to (one person) becomes assignees (a list). Leads add or remove one person at a time.
alter table sunday_tasks add column if not exists assignees uuid[] not null default '{}';
update sunday_tasks set assignees = array[assigned_to] where assigned_to is not null and assignees = '{}';
alter table sunday_tasks drop column if exists assigned_to;
drop function if exists sunday_task_assign(bigint, uuid);

-- p_on true adds the person, false takes them off. p_member null with p_on false clears everyone.
create or replace function sunday_task_assign(p_id bigint, p_member uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  t record;
  v_day date;
begin
  if not is_sunday_staff() then raise exception 'Only leads and admins can assign tasks'; end if;
  select * into t from sunday_tasks where id = p_id for update;
  if t.id is null or t.plan_id is null then raise exception 'Task not found'; end if;
  if p_member is null then
    if p_on then raise exception 'Pick someone'; end if;
    update sunday_tasks set assignees = '{}' where id = p_id;
    return;
  end if;
  if not p_on then
    update sunday_tasks set assignees = array_remove(assignees, p_member) where id = p_id;
    return;
  end if;
  if p_member = any (t.assignees) then return; end if;
  if not exists (select 1 from sunday_roster where plan_id = t.plan_id and member_id = p_member and coalesce(status, '') <> 'declined') then
    raise exception 'That person isn’t serving this Sunday';
  end if;
  if cardinality(t.assignees) >= 20 then raise exception 'That’s a lot of people. Take someone off first.'; end if;
  update sunday_tasks set assignees = array_append(assignees, p_member) where id = p_id;
  if p_member <> current_member_id() then
    select day into v_day from sunday_plans where id = t.plan_id;
    insert into notifications (site, kind, title, body, link, member_id)
    values ('sunday', 'sunday', 'You’re on: ' || t.name,
            coalesce(to_char(t.at, 'FMHH12:MI AM') || ' · ', '') || to_char(v_day, 'FMDay, Mon FMDD') || ' · from ' || coalesce(my_name(), 'your lead'),
            '#/sunday', p_member);
  end if;
end $$;
revoke execute on function sunday_task_assign(bigint, uuid, boolean) from public, anon;
grant execute on function sunday_task_assign(bigint, uuid, boolean) to authenticated;
