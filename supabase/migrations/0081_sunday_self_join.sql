-- Sunday Team: people make their own profile (QR code on the wall).
-- The Planning Center sync no longer makes profiles. It only links people who already have one.
-- A self-made profile opens the app only once the sync finds the same email on the
-- Facilities team in Planning Center (that sets pco_person_id).

create or replace function can_use_sunday() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(is_sunday_staff() or (select sunday_role is not null and pco_person_id is not null
                                          from team_members where id = current_member_id()), false)
$$;

create or replace function sunday_join(p_name text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_email text := lower(auth.jwt() ->> 'email');
  v_name  text := btrim(coalesce(p_name, ''));
begin
  if v_email is null or auth.uid() is null then raise exception 'Sign in first'; end if;
  if not exists (select 1 from auth.users where id = auth.uid() and email_confirmed_at is not null) then
    raise exception 'Confirm your email first (check your inbox)';
  end if;
  if length(v_name) < 2 or length(v_name) > 80 then raise exception 'Enter your full name'; end if;
  if exists (select 1 from team_members where lower(email) = v_email) then
    raise exception 'You already have a profile. Reload the page.';
  end if;
  perform set_config('app.team_edit', 'on', true);
  insert into team_members (name, email, role, sunday_role, active)
  values (v_name, v_email, 'none', 'member', true);
  -- Look them up in Planning Center now (the sync skips if it ran in the last minute).
  perform net.http_post(url := 'https://cwuzlpgicxymezvghqgn.supabase.co/functions/v1/pco-sync',
    body := '{}'::jsonb, headers := '{"Content-Type": "application/json"}'::jsonb);
end $$;

revoke execute on function sunday_join(text) from public, anon;
grant execute on function sunday_join(text) to authenticated;
