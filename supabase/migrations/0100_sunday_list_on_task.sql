-- The running list belongs to the "Serve Team List" item on The day: leads keep it on The day
-- page, and on Sunday it shows under that item for the team to check off.
alter table sunday_tasks add column if not exists show_list boolean not null default false;

create or replace function sunday_ensure_tasks(p_plan text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not can_use_sunday() then raise exception 'No access'; end if;
  if not exists (select 1 from sunday_plans where id = p_plan) then return; end if;
  perform pg_advisory_xact_lock(hashtext('sunday_tasks:' || p_plan));
  if exists (select 1 from sunday_tasks where plan_id = p_plan) then return; end if;
  insert into sunday_tasks (plan_id, at, name, note, sort, auto, guide_id, show_list, template_id)
  select p_plan, at, name, note, sort, auto, guide_id, show_list, id from sunday_tasks where plan_id is null order by at nulls last, sort, id;
end $$;

create or replace function sunday_template_flow() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_today date := (now() at time zone 'America/Chicago')::date;
begin
  if tg_op = 'INSERT' then
    if new.plan_id is not null then return null; end if;
    insert into sunday_tasks (plan_id, at, name, note, sort, auto, guide_id, show_list, template_id)
    select p.id, new.at, new.name, new.note, new.sort, new.auto, new.guide_id, new.show_list, new.id
      from sunday_plans p
     where p.day >= v_today and exists (select 1 from sunday_tasks t where t.plan_id = p.id);
  elsif tg_op = 'UPDATE' then
    if new.plan_id is not null then return null; end if;
    update sunday_tasks t set at = new.at, name = new.name, note = new.note, sort = new.sort, auto = new.auto,
                              guide_id = new.guide_id, show_list = new.show_list
      from sunday_plans p
     where t.template_id = new.id and p.id = t.plan_id and p.day >= v_today and not t.done;
  else
    if old.plan_id is not null then return null; end if;
    delete from sunday_tasks t using sunday_plans p
     where t.template_id = old.id and p.id = t.plan_id and p.day >= v_today and not t.done;
  end if;
  return null;
end $$;

-- Only leads add to the list (they keep it on The day page); anyone serving checks items off.
create or replace function sunday_list_add(p_body text) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_body text := btrim(coalesce(p_body, '')); v_id bigint;
begin
  if not is_sunday_staff() then raise exception 'Only leads can add to the serve team list'; end if;
  if length(v_body) < 1 or length(v_body) > 300 then raise exception 'Say what needs doing (300 letters at most)'; end if;
  if (select count(*) from sunday_list where added_by = current_member_id() and created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'Slow down a little, then try again';
  end if;
  insert into sunday_list (body, added_by, added_name) values (v_body, current_member_id(), my_name()) returning id into v_id;
  return v_id;
end $$;

update sunday_tasks set show_list = true where plan_id is null and lower(name) in ('serve team list', 'staff list', 'list');
