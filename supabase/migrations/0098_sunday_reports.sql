-- Feedback works like TrendaRS "Report a problem": one sentence from the person, and the app
-- sends what led there (screen, last taps, errors, device) and a picture of the screen.
-- Pictures go in a private bucket, in a folder per person; leads can see them.
alter table sunday_feedback add column if not exists expected text check (length(expected) <= 2000);
alter table sunday_feedback add column if not exists context jsonb check (octet_length(context::text) <= 30000);
alter table sunday_feedback add column if not exists shot_path text check (length(shot_path) <= 200);
alter table sunday_feedback alter column kind set default 'app';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('sunday-reports', 'sunday-reports', false, 2000000, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = 2000000, allowed_mime_types = array['image/jpeg'];

drop policy if exists sunday_reports_put on storage.objects;
create policy sunday_reports_put on storage.objects for insert to authenticated
  with check (bucket_id = 'sunday-reports' and (storage.foldername(name))[1] = auth.uid()::text and can_use_sunday());
drop policy if exists sunday_reports_get on storage.objects;
create policy sunday_reports_get on storage.objects for select to authenticated
  using (bucket_id = 'sunday-reports' and (is_sunday_staff() or (storage.foldername(name))[1] = auth.uid()::text));

drop function if exists sunday_feedback_send(text, text, text, text);
create or replace function sunday_feedback_send(p_body text, p_expected text default null, p_context jsonb default null, p_shot text default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := current_member_id();
  v_body text := btrim(coalesce(p_body, ''));
  v_exp text := nullif(btrim(coalesce(p_expected, '')), '');
  v_ctx jsonb := p_context;
  v_plan text;
  v_id bigint;
begin
  if v_me is null or not can_use_sunday() then raise exception 'No access'; end if;
  if length(v_body) < 3 or length(v_body) > 2000 then raise exception 'Say in a few words what went wrong'; end if;
  if length(v_exp) > 2000 then raise exception 'That’s too long'; end if;
  if p_shot is not null and p_shot !~ ('^' || auth.uid()::text || '/[0-9]{10,16}\.jpg$') then raise exception 'Bad picture'; end if;
  if v_ctx is not null then
    if jsonb_typeof(v_ctx) <> 'object' or octet_length(v_ctx::text) > 30000 then v_ctx := null;
    else
      -- No emails in what's kept (the page already strips phone numbers from the text it sends).
      v_ctx := regexp_replace(v_ctx::text, '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '[email]', 'g')::jsonb;
    end if;
  end if;
  if (select count(*) from sunday_feedback where member_id = v_me and created_at > now() - interval '1 hour') >= 15 then
    raise exception 'That’s a lot of reports in a short time. Try again in a bit.';
  end if;
  select id into v_plan from sunday_plans where day <= (now() at time zone 'America/Chicago')::date order by day desc limit 1;
  insert into sunday_feedback (member_id, name, plan_id, kind, body, expected, context, shot_path, page, device)
  values (v_me, my_name(), v_plan, 'app', v_body, v_exp, v_ctx, p_shot,
          left(v_ctx ->> 'url', 200), left(v_ctx #>> '{device,userAgent}', 300))
  returning id into v_id;
  insert into notifications (site, kind, title, body, link, member_id)
  select 'sunday', 'sunday', 'Problem reported by ' || coalesce(my_name(), 'the team'), left(v_body, 300), '#/sunfeedback', m.id
    from team_members m
   where m.active and m.id <> v_me and (m.sunday_role = 'lead' or m.role = 'admin');
  return v_id;
end $$;
revoke execute on function sunday_feedback_send(text, text, jsonb, text) from public, anon;
grant execute on function sunday_feedback_send(text, text, jsonb, text) to authenticated;

-- "Done" now tells the sender it's fixed.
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
  if not found then raise exception 'That report is gone'; end if;
  update sunday_feedback set status = p_status,
    reply = coalesce(v_reply, reply),
    replied_by = case when v_reply is not null then my_name() else replied_by end,
    replied_at = case when v_reply is not null then now() else replied_at end
  where id = p_id;
  if f.member_id is not null and f.member_id <> current_member_id()
     and (v_reply is not null or (p_status = 'done' and f.status <> 'done')) then
    insert into notifications (site, kind, title, body, link, member_id)
    values ('sunday', 'sunday',
            case when p_status = 'done' and f.status <> 'done' then 'Fixed: the problem you reported'
                 else coalesce(my_name(), 'A lead') || ' replied to your report' end,
            left(coalesce(v_reply, f.body), 300), '#/sunfeedback', f.member_id);
  end if;
end $$;
