-- "Use in Claude": each person can make one private link for their own Claude
-- connector. Only a hash of the link is kept; the link itself is shown once.
-- The connector (Edge Function facilities-mcp) looks the hash up to know who
-- is calling, then acts as that person with their own sign-in, so every rule
-- the website follows applies there too. The session columns are the
-- connector's own cache of that person's sign-in: only the service role
-- (the Edge Function) can read this table.
create extension if not exists pgcrypto with schema extensions;

create table if not exists connector_links (
  user_id        uuid primary key references auth.users(id) on delete cascade,
  token_hash     text not null unique,
  created_at     timestamptz not null default now(),
  last_used_at   timestamptz,
  access_token   text,
  refresh_token  text,
  token_expires  timestamptz
);
alter table connector_links enable row level security;   -- no policies: nobody but the service role
revoke all on connector_links from anon, authenticated;

-- Make (or replace) my link. Returns the link once; only its hash is stored.
create or replace function create_connector_link() returns text
language plpgsql security definer set search_path = public, extensions as $$
declare v_token text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if current_member_id() is null then raise exception 'Only people on the team can link Claude'; end if;
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into connector_links (user_id, token_hash)
  values (auth.uid(), encode(extensions.digest(v_token, 'sha256'), 'hex'))
  on conflict (user_id) do update
    set token_hash = excluded.token_hash, created_at = now(), last_used_at = null,
        access_token = null, refresh_token = null, token_expires = null;
  return v_token;
end $$;

-- Turn my link off.
create or replace function delete_connector_link() returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from connector_links where user_id = auth.uid();
end $$;

-- Do I have a link, and when was it last used? (Never the link itself.)
create or replace function connector_link_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_build_object('linked', true, 'created_at', created_at, 'last_used_at', last_used_at)
                     from connector_links where user_id = auth.uid()), jsonb_build_object('linked', false))
$$;

revoke execute on function create_connector_link(), delete_connector_link(), connector_link_status() from public, anon;
grant execute on function create_connector_link(), delete_connector_link(), connector_link_status() to authenticated;
