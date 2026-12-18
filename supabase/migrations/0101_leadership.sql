-- Facilities Leadership app (/leadership): a private library for sensitive things (plumbing issues,
-- videos, 3D renderings, files, links). Only the people in leadership_people can see or change any of it.
-- Access is pinned to the login email too, so changing someone's email on the People page can't hand it over.
create table if not exists leadership_people (
  member_id uuid primary key references team_members(id) on delete cascade,
  email text not null
);
alter table leadership_people enable row level security;
revoke all on leadership_people from anon, authenticated;
insert into leadership_people (member_id, email)
select id, lower(email) from team_members where lower(email) in ('max.trenda@mercyculture.com', 'kenny.holt@mercyculture.com')
on conflict (member_id) do update set email = excluded.email;

create or replace function is_leader() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from leadership_people l join team_members m on m.id = l.member_id
                  where m.active and l.member_id = current_member_id()
                    and l.email = lower(auth.jwt() ->> 'email'))
$$;
revoke execute on function is_leader() from public, anon;
grant execute on function is_leader() to authenticated;

create table if not exists lead_topics (
  id bigint generated always as identity primary key,
  title text not null check (length(title) between 1 and 120),
  icon text check (icon is null or length(icon) <= 8),
  notes text check (notes is null or length(notes) <= 20000),
  sort int not null default 0,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text
);
create table if not exists lead_files (
  id bigint generated always as identity primary key,
  topic_id bigint not null references lead_topics(id) on delete cascade,
  kind text not null check (kind in ('file', 'link')),
  title text not null check (length(title) between 1 and 200),
  note text check (note is null or length(note) <= 2000),
  path text check (path is null or length(path) <= 400),
  mime text check (mime is null or length(mime) <= 120),
  size bigint,
  url text check (url is null or (url ~* '^https://' and length(url) <= 2000)),
  added_by text,
  created_at timestamptz not null default now(),
  check ((kind = 'file' and path is not null) or (kind = 'link' and url is not null))
);
create index if not exists lead_files_topic on lead_files (topic_id, created_at);

alter table lead_topics enable row level security;
alter table lead_files enable row level security;
revoke all on lead_topics, lead_files from anon;
grant select, insert, update, delete on lead_topics, lead_files to authenticated;
drop policy if exists lead_topics_all on lead_topics;
create policy lead_topics_all on lead_topics for all to authenticated using (is_leader()) with check (is_leader());
drop policy if exists lead_files_all on lead_files;
create policy lead_files_all on lead_files for all to authenticated using (is_leader()) with check (is_leader());

-- Who changed it, stamped by the database (not trusted from the page).
create or replace function lead_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'lead_topics' then
    if tg_op = 'INSERT' then new.created_by := my_name(); new.created_at := now(); end if;
    new.updated_by := my_name(); new.updated_at := now();
  else
    if tg_op = 'INSERT' then new.added_by := my_name(); new.created_at := now(); end if;
  end if;
  return new;
end $$;
revoke execute on function lead_stamp() from public, anon, authenticated;
drop trigger if exists lead_topics_stamp on lead_topics;
create trigger lead_topics_stamp before insert or update on lead_topics for each row execute function lead_stamp();
drop trigger if exists lead_files_stamp on lead_files;
create trigger lead_files_stamp before insert on lead_files for each row execute function lead_stamp();

-- Private file storage: videos, pictures, PDFs and 3D models. Only leaders can read, add or remove.
insert into storage.buckets (id, name, public) values ('leadership', 'leadership', false)
on conflict (id) do update set public = false;
drop policy if exists leadership_read on storage.objects;
create policy leadership_read on storage.objects for select to authenticated using (bucket_id = 'leadership' and is_leader());
drop policy if exists leadership_add on storage.objects;
create policy leadership_add on storage.objects for insert to authenticated with check (bucket_id = 'leadership' and is_leader());
drop policy if exists leadership_remove on storage.objects;
create policy leadership_remove on storage.objects for delete to authenticated using (bucket_id = 'leadership' and is_leader());

insert into lead_topics (title, icon, notes, sort)
select 'Plumbing issues', '🚰', null, 10 where not exists (select 1 from lead_topics);
