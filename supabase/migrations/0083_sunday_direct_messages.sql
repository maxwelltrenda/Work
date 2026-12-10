-- Sunday Team: direct messages. Anyone in the Sunday app can message anyone else in it.
-- Only the two people in a conversation can read it. Sending also sends a phone alert.

-- Who is in the Sunday app (can be messaged): admins, leads, and members matched to Planning Center.
create or replace function sunday_member_ok(p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from team_members t where t.id = p_id and t.active and t.email is not null
                   and (t.role = 'admin' or t.sunday_role = 'lead' or (t.sunday_role is not null and t.pco_person_id is not null)))
$$;
revoke execute on function sunday_member_ok(uuid) from public, anon, authenticated;

create table if not exists sunday_dms (
  id         bigint generated always as identity primary key,
  from_id    uuid not null references team_members(id) on delete cascade,
  to_id      uuid not null references team_members(id) on delete cascade,
  body       text not null check (length(body) between 1 and 2000),
  created_at timestamptz not null default now(),
  read_at    timestamptz,
  check (from_id <> to_id)
);
create index if not exists sunday_dms_to on sunday_dms (to_id, id);
create index if not exists sunday_dms_from on sunday_dms (from_id, id);

alter table sunday_dms enable row level security;
drop policy if exists sunday_dms_read on sunday_dms;
create policy sunday_dms_read on sunday_dms for select to authenticated
  using (current_member_id() in (from_id, to_id));
-- No insert/update/delete policies: writes go through the functions below.

-- The people you can message: names only.
create or replace function sunday_people() returns table (id uuid, name text, lead boolean)
language sql stable security definer set search_path = public as $$
  select t.id, t.name, (t.sunday_role = 'lead') from team_members t
   where can_use_sunday() and t.id <> current_member_id() and sunday_member_ok(t.id)
   order by t.name
$$;

create or replace function sunday_dm_send(p_to uuid, p_body text) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := current_member_id();
  v_body text := btrim(coalesce(p_body, ''));
  v_id bigint;
begin
  if v_me is null or not can_use_sunday() then raise exception 'No access'; end if;
  if p_to is null or p_to = v_me or not sunday_member_ok(p_to) then raise exception 'You can’t message that person here'; end if;
  if length(v_body) < 1 or length(v_body) > 2000 then raise exception 'Message is empty or too long'; end if;
  if (select count(*) from sunday_dms where from_id = v_me and created_at > now() - interval '1 minute') >= 20 then
    raise exception 'Slow down a little, then try again';
  end if;
  insert into sunday_dms (from_id, to_id, body) values (v_me, p_to, v_body) returning id into v_id;
  insert into notifications (site, kind, title, body, link, member_id)
  values ('sunday', 'sunday', 'Message from ' || coalesce(my_name(), 'the team'), left(v_body, 300), '#/sundm', p_to);
  return v_id;
end $$;

create or replace function sunday_dm_read(p_with uuid) returns void
language sql security definer set search_path = public as $$
  update sunday_dms set read_at = now() where to_id = current_member_id() and from_id = p_with and read_at is null
$$;

revoke execute on function sunday_people(), sunday_dm_send(uuid, text), sunday_dm_read(uuid) from public, anon;
grant execute on function sunday_people(), sunday_dm_send(uuid, text), sunday_dm_read(uuid) to authenticated;
