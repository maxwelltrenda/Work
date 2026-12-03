-- Photo upload rules looked up the item/tool by its own "name" column instead of the
-- file's path (items and tools both have a name column, which hid storage.objects.name).
-- So only full admins could add photos. Point each rule at the file's path.
drop policy if exists item_photos_admin on storage.objects;
create policy item_photos_admin on storage.objects for all to authenticated
  using (bucket_id = 'item-photos' and (is_org_admin() or (is_team_admin() and exists (
    select 1 from items i where i.id::text = (storage.foldername(objects.name))[1] and i.category <> 'events'))))
  with check (bucket_id = 'item-photos' and (is_org_admin() or (is_team_admin() and exists (
    select 1 from items i where i.id::text = (storage.foldername(objects.name))[1] and i.category <> 'events'))));

drop policy if exists item_photos_events on storage.objects;
create policy item_photos_events on storage.objects for all to authenticated
  using (bucket_id = 'item-photos' and can_edit_tool('events') and exists (
    select 1 from items i where i.id::text = (storage.foldername(objects.name))[1] and i.category = 'events'))
  with check (bucket_id = 'item-photos' and can_edit_tool('events') and exists (
    select 1 from items i where i.id::text = (storage.foldername(objects.name))[1] and i.category = 'events'));

drop policy if exists item_photos_paint on storage.objects;
create policy item_photos_paint on storage.objects for all to authenticated
  using (bucket_id = 'item-photos' and my_role() = 'maintenance' and exists (
    select 1 from items i where i.id::text = (storage.foldername(objects.name))[1] and i.category = 'paint'))
  with check (bucket_id = 'item-photos' and my_role() = 'maintenance' and exists (
    select 1 from items i where i.id::text = (storage.foldername(objects.name))[1] and i.category = 'paint'));

drop policy if exists item_photos_read on storage.objects;
create policy item_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'item-photos' and exists (
    select 1 from items i where i.id::text = (storage.foldername(objects.name))[1] and can_see_stock(i.category)));

drop policy if exists tool_photos_admin on storage.objects;
create policy tool_photos_admin on storage.objects for all to authenticated
  using (bucket_id = 'tool-photos' and (is_org_admin() or (is_team_admin() and exists (
    select 1 from tools t where t.id::text = (storage.foldername(objects.name))[1] and t.site = 'facilities'))))
  with check (bucket_id = 'tool-photos' and (is_org_admin() or (is_team_admin() and exists (
    select 1 from tools t where t.id::text = (storage.foldername(objects.name))[1] and t.site = 'facilities'))));

drop policy if exists tool_photos_events on storage.objects;
create policy tool_photos_events on storage.objects for all to authenticated
  using (bucket_id = 'tool-photos' and can_edit_tool('events') and exists (
    select 1 from tools t where t.id::text = (storage.foldername(objects.name))[1] and t.site = 'events'))
  with check (bucket_id = 'tool-photos' and can_edit_tool('events') and exists (
    select 1 from tools t where t.id::text = (storage.foldername(objects.name))[1] and t.site = 'events'));

drop policy if exists tool_photos_media on storage.objects;
create policy tool_photos_media on storage.objects for all to authenticated
  using (bucket_id = 'tool-photos' and can_edit_tool('media') and exists (
    select 1 from tools t where t.id::text = (storage.foldername(objects.name))[1] and t.site = 'media'))
  with check (bucket_id = 'tool-photos' and can_edit_tool('media') and exists (
    select 1 from tools t where t.id::text = (storage.foldername(objects.name))[1] and t.site = 'media'));

drop policy if exists tool_photos_read on storage.objects;
create policy tool_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'tool-photos' and exists (
    select 1 from tools t where t.id::text = (storage.foldername(objects.name))[1] and can_see_tool(t.site)));
