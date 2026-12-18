-- Feedback in the Sunday app (like TrendaRS bug reports): anyone sends feedback about the
-- Sunday or the app; leads see it all, mark it seen or done and can reply. The sender gets an
-- alert when a lead replies or marks it done.
create table if not exists sunday_feedback (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  member_id uuid references team_members(id) on delete set null,
  name text,
  plan_id text,
  kind text not null default 'sunday' check (kind in ('sunday', 'app')),
  body text not null check (length(body) between 1 and 2000),
  page text check (length(page) <= 200),
  device text check (length(device) <= 300),
  status text not null default 'new' check (status in ('new', 'seen', 'done')),
  reply text check (length(reply) <= 2000),
  replied_by text,
  replied_at timestamptz
);
create index if not exists sunday_feedback_member on sunday_feedback (member_id);
alter table sunday_feedback enable row level security;
drop policy if exists sunday_feedback_read on sunday_feedback;
create policy sunday_feedback_read on sunday_feedback for select to authenticated
  using (is_sunday_staff() or (member_id = current_member_id() and can_use_sunday()));
revoke all on sunday_feedback from anon;
grant select on sunday_feedback to authenticated;

create or replace function sunday_feedback_send(p_kind text, p_body text, p_page text default null, p_device text default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := current_member_id();
  v_body text := btrim(coalesce(p_body, ''));
  v_plan text;
  v_id bigint;
begin
  if v_me is null or not can_use_sunday() then raise exception 'No access'; end if;
  if p_kind not in ('sunday', 'app') then raise exception 'Pick what it’s about'; end if;
  if length(v_body) < 1 or length(v_body) > 2000 then raise exception 'Feedback is empty or too long'; end if;
  if (select count(*) from sunday_feedback where member_id = v_me and created_at > now() - interval '10 minutes') >= 10 then
    raise exception 'Slow down a little, then try again';
  end if;
  -- The Sunday it's about: today's, or the last one.
  select id into v_plan from sunday_plans where day <= (now() at time zone 'America/Chicago')::date order by day desc limit 1;
  insert into sunday_feedback (member_id, name, plan_id, kind, body, page, device)
  values (v_me, my_name(), case when p_kind = 'sunday' then v_plan end, p_kind, v_body,
          left(nullif(btrim(coalesce(p_page, '')), ''), 200), left(nullif(btrim(coalesce(p_device, '')), ''), 300))
  returning id into v_id;
  insert into notifications (site, kind, title, body, link, member_id)
  select 'sunday', 'sunday', 'Feedback from ' || coalesce(my_name(), 'the team'), left(v_body, 300), '#/sunfeedback', m.id
    from team_members m
   where m.active and m.id <> v_me and (m.sunday_role = 'lead' or m.role = 'admin');
  return v_id;
end $$;

create or replace function sunday_feedback_answer(p_id bigint, p_status text, p_reply text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  f sunday_feedback;
  v_reply text := nullif(btrim(coalesce(p_reply, '')), '');
begin
  if not is_sunday_staff() then raise exception 'Only leads can do that'; end if;
  if p_status not in ('new', 'seen', 'done') then raise exception 'Bad status'; end if;
  if length(v_reply) > 2000 then raise exception 'Reply is too long'; end if;
  select * into f from sunday_feedback where id = p_id for update;
  if not found then raise exception 'That feedback is gone'; end if;
  update sunday_feedback set status = p_status,
    reply = coalesce(v_reply, reply),
    replied_by = case when v_reply is not null then my_name() else replied_by end,
    replied_at = case when v_reply is not null then now() else replied_at end
  where id = p_id;
  if f.member_id is not null and f.member_id <> current_member_id()
     and (v_reply is not null or (p_status = 'done' and f.status <> 'done')) then
    insert into notifications (site, kind, title, body, link, member_id)
    values ('sunday', 'sunday',
            case when v_reply is not null then coalesce(my_name(), 'A lead') || ' replied to your feedback' else 'Your feedback was taken care of' end,
            left(coalesce(v_reply, f.body), 300), '#/sunfeedback', f.member_id);
  end if;
end $$;

revoke execute on function sunday_feedback_send(text, text, text, text), sunday_feedback_answer(bigint, text, text) from public, anon;
grant execute on function sunday_feedback_send(text, text, text, text), sunday_feedback_answer(bigint, text, text) to authenticated;
