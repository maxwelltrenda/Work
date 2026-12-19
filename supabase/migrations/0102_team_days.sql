-- Team days (Facilities app, Work → Team days): a dated checklist for a whole-team day like the Jan 2 clean day.
-- Leads (admin / Facilities admin) build the list and assign people; anyone on the Facilities team checks items off.
create or replace function is_fac_lead() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(my_role() in ('admin', 'fac_admin'), false)
$$;
revoke execute on function is_fac_lead() from public, anon;
grant execute on function is_fac_lead() to authenticated;

create table if not exists team_days (
  id bigint generated always as identity primary key,
  day date not null,
  title text not null check (length(title) between 1 and 120),
  notes text check (notes is null or length(notes) <= 5000),
  created_by text,
  created_at timestamptz not null default now()
);
create table if not exists team_day_items (
  id bigint generated always as identity primary key,
  team_day_id bigint not null references team_days(id) on delete cascade,
  area text check (area is null or length(area) <= 120),
  body text not null check (length(body) between 1 and 500),
  sort int not null default 0,
  assignees uuid[] not null default '{}',
  done_at timestamptz,
  done_by text
);
create index if not exists team_day_items_day on team_day_items (team_day_id, sort);

alter table team_days enable row level security;
alter table team_day_items enable row level security;
revoke all on team_days, team_day_items from anon;
grant select, insert, update, delete on team_days, team_day_items to authenticated;
drop policy if exists team_days_read on team_days;
create policy team_days_read on team_days for select to authenticated using (can_see_boards());
drop policy if exists team_days_write on team_days;
create policy team_days_write on team_days for all to authenticated using (is_fac_lead()) with check (is_fac_lead());
drop policy if exists team_day_items_read on team_day_items;
create policy team_day_items_read on team_day_items for select to authenticated using (can_see_boards());
drop policy if exists team_day_items_write on team_day_items;
create policy team_day_items_write on team_day_items for all to authenticated using (is_fac_lead()) with check (is_fac_lead());

create or replace function team_days_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
begin new.created_by := my_name(); new.created_at := now(); return new; end $$;
revoke execute on function team_days_stamp() from public, anon, authenticated;
drop trigger if exists team_days_stamp on team_days;
create trigger team_days_stamp before insert on team_days for each row execute function team_days_stamp();

-- Anyone on the team checks an item off (or back on). The name comes from the login, not the page.
create or replace function team_day_tick(p_id bigint, p_done boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not can_edit_boards() then raise exception 'Only the Facilities team can check these off'; end if;
  update team_day_items set done_at = case when p_done then now() end, done_by = case when p_done then my_name() end where id = p_id;
  if not found then raise exception 'That item is gone'; end if;
end $$;
revoke execute on function team_day_tick(bigint, boolean) from public, anon;
grant execute on function team_day_tick(bigint, boolean) to authenticated;
