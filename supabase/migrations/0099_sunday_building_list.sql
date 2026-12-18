-- Building list: one running list for Sundays. Anyone on the team adds what needs doing in the
-- building; it shows every Sunday until someone checks it off, then it goes away (kept for the record).
create table if not exists sunday_list (
  id bigint generated always as identity primary key,
  body text not null check (length(body) between 1 and 300),
  added_by uuid references team_members(id) on delete set null,
  added_name text,
  created_at timestamptz not null default now(),
  done_at timestamptz,
  done_by text,
  done_plan_id text
);
create index if not exists sunday_list_open on sunday_list (created_at) where done_at is null;
alter table sunday_list enable row level security;
drop policy if exists sunday_list_read on sunday_list;
create policy sunday_list_read on sunday_list for select to authenticated using (can_use_sunday());
revoke all on sunday_list from anon;
grant select on sunday_list to authenticated;

create or replace function sunday_list_add(p_body text) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_body text := btrim(coalesce(p_body, '')); v_id bigint;
begin
  if not can_use_sunday() then raise exception 'No access'; end if;
  if length(v_body) < 1 or length(v_body) > 300 then raise exception 'Say what needs doing (300 letters at most)'; end if;
  if (select count(*) from sunday_list where added_by = current_member_id() and created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'Slow down a little, then try again';
  end if;
  insert into sunday_list (body, added_by, added_name) values (v_body, current_member_id(), my_name()) returning id into v_id;
  return v_id;
end $$;

create or replace function sunday_list_done(p_id bigint, p_done boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_plan text;
begin
  if not can_use_sunday() then raise exception 'No access'; end if;
  select id into v_plan from sunday_plans where day >= (now() at time zone 'America/Chicago')::date order by day limit 1;
  update sunday_list set done_at = case when p_done then now() end,
                         done_by = case when p_done then my_name() end,
                         done_plan_id = case when p_done then v_plan end
   where id = p_id;
end $$;

create or replace function sunday_list_remove(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (is_sunday_staff() or exists (select 1 from sunday_list where id = p_id and added_by = current_member_id())) then
    raise exception 'Only a lead or the person who added it can remove it';
  end if;
  delete from sunday_list where id = p_id;
end $$;

revoke execute on function sunday_list_add(text), sunday_list_done(bigint, boolean), sunday_list_remove(bigint) from public, anon;
grant execute on function sunday_list_add(text), sunday_list_done(bigint, boolean), sunday_list_remove(bigint) to authenticated;
