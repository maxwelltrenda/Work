-- "Put the app on your home screen" card: remembered per profile, not per phone.
alter table team_members add column if not exists install_hidden_at timestamptz;

create or replace function hide_install_card() returns void
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('app.team_edit', 'on', true);
  update team_members set install_hidden_at = now()
   where id = current_member_id() and install_hidden_at is null;
end $$;
revoke execute on function hide_install_card() from public, anon;
grant execute on function hide_install_card() to authenticated;
