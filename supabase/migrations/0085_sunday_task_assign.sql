-- Sunday Team: leads can put someone on a task for a Sunday. That person gets a phone alert.
alter table sunday_tasks add column if not exists assigned_to uuid references team_members(id) on delete set null;

create or replace function sunday_task_assign(p_id bigint, p_member uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  t record;
  v_day date;
begin
  if not is_sunday_staff() then raise exception 'Only leads and admins can assign tasks'; end if;
  select * into t from sunday_tasks where id = p_id;
  if t.id is null or t.plan_id is null then raise exception 'Task not found'; end if;
  if p_member is not null and not exists (select 1 from sunday_roster where plan_id = t.plan_id and member_id = p_member and coalesce(status, '') <> 'declined') then
    raise exception 'That person isn’t serving this Sunday';
  end if;
  update sunday_tasks set assigned_to = p_member where id = p_id;
  if p_member is not null and p_member is distinct from t.assigned_to and p_member <> current_member_id() then
    select day into v_day from sunday_plans where id = t.plan_id;
    insert into notifications (site, kind, title, body, link, member_id)
    values ('sunday', 'sunday', 'You’re on: ' || t.name,
            coalesce(to_char(t.at, 'FMHH12:MI AM') || ' · ', '') || to_char(v_day, 'FMDay, Mon FMDD') || ' · from ' || coalesce(my_name(), 'your lead'),
            '#/sunday', p_member);
  end if;
end $$;
revoke execute on function sunday_task_assign(bigint, uuid) from public, anon;
grant execute on function sunday_task_assign(bigint, uuid) to authenticated;
