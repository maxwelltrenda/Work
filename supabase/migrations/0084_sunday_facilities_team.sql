-- Everyone with a Facilities app profile is in the Sunday app too (and can be messaged).
create or replace function can_use_sunday() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(is_sunday_staff() or (select (sunday_role is not null and pco_person_id is not null)
                                               or role in ('fac_admin', 'member', 'maintenance', 'custodian')
                                          from team_members where id = current_member_id()), false)
$$;

create or replace function sunday_member_ok(p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from team_members t where t.id = p_id and t.active and t.email is not null
                   and (t.role in ('admin', 'fac_admin', 'member', 'maintenance', 'custodian') or t.sunday_role = 'lead'
                        or (t.sunday_role is not null and t.pco_person_id is not null)))
$$;
revoke execute on function sunday_member_ok(uuid) from public, anon, authenticated;
