-- People: "last online" and a Nudge button.
-- last_seen_at: set by the app when someone opens it (at most every 2 minutes).
-- people_activity(): admins see each person's last online and the last thing they
-- did in the app (timer, check-off, note, scan, tool sign-out).
-- nudge_member(): an admin sends someone a reminder to use the app (phone alert if
-- they turned alerts on, and in their Alerts list). Once an hour per person.

alter table team_members add column if not exists last_seen_at timestamptz;

create or replace function touch_seen() returns void
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('app.team_edit', 'on', true);
  update team_members set last_seen_at = now()
   where id = current_member_id() and (last_seen_at is null or last_seen_at < now() - interval '2 minutes');
end $$;
revoke execute on function touch_seen() from public, anon;
grant execute on function touch_seen() to authenticated;

alter table notifications drop constraint if exists notifications_kind_check;
alter table notifications add constraint notifications_kind_check
  check (kind in ('out', 'in', 'low', 'done', 'assigned', 'sunday', 'nudge'));

create or replace function people_activity()
returns table (member_id uuid, last_seen_at timestamptz, last_action_at timestamptz, has_push boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_team_admin() then raise exception 'Only admins can see this'; end if;
  return query
  select m.id, m.last_seen_at,
    greatest(
      (select max(w.started_at) from work_sessions w where w.member_id = m.id),
      (select max(c.started_at) from checklist_time c where c.started_by = m.name or c.ended_by = m.name),
      (select max(t.started_at) from maint_time t where t.started_by = m.name or t.ended_by = m.name),
      (select max(r.done_at) from pm_runs r where r.done_by = m.id),
      (select max(u.created_at) from maint_updates u where u.author = m.name),
      (select max(n.created_at) from task_notes n where n.member_id = m.id),
      (select max(p.started_at) from pulled_work p where p.member_id = m.id),
      (select max(i.created_at) from item_transactions i where i.member_id = m.id or i.recorded_by = m.id),
      (select max(k.checked_out_at) from tool_checkouts k where k.borrower_id = m.id or k.out_by = m.id),
      (select max(k.returned_at) from tool_checkouts k where k.in_by = m.id)
    ),
    exists (select 1 from push_subscriptions s where s.member_id = m.id)
  from team_members m where m.active;
end $$;
revoke execute on function people_activity() from public, anon;
grant execute on function people_activity() to authenticated;

create or replace function nudge_member(p_member uuid, p_note text default null) returns json
language plpgsql security definer set search_path = public as $$
declare
  v_name text;
  v_note text := left(btrim(coalesce(p_note, '')), 300);
begin
  if not is_team_admin() then raise exception 'Only admins can nudge'; end if;
  select name into v_name from team_members where id = p_member and active and email is not null;
  if v_name is null then raise exception 'That person can''t sign in to the app'; end if;
  if p_member = current_member_id() then raise exception 'You can''t nudge yourself'; end if;
  if exists (select 1 from notifications where member_id = p_member and kind = 'nudge' and created_at > now() - interval '1 hour') then
    raise exception '% was already nudged in the last hour', split_part(v_name, ' ', 1);
  end if;
  insert into notifications (site, kind, title, body, link, member_id)
  values ('facilities', 'nudge', 'Reminder from ' || split_part(my_name(), ' ', 1),
          coalesce(nullif(v_note, ''), 'Please open the Facilities app and keep your list up to date: start your timers and check things off as you go.'),
          '#/myday', p_member);
  return json_build_object('has_push', exists (select 1 from push_subscriptions where member_id = p_member));
end $$;
revoke execute on function nudge_member(uuid, text) from public, anon;
grant execute on function nudge_member(uuid, text) to authenticated;
