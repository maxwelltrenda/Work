-- Sunday Team guides: how-to pages for the people serving on Sunday (Open Up, each shift...).
-- Everyone in the Sunday app can read them; Sunday leads and admins add and edit them.
-- Started from the Facilities "Sunday Page" in Notion.

create table if not exists sunday_guides (
  id bigint generated always as identity primary key,
  title text not null check (length(title) between 1 and 100),
  icon text check (icon is null or length(icon) <= 8),
  body_md text not null default '' check (length(body_md) <= 30000),
  sort int not null default 0,
  updated_at timestamptz not null default now(),
  updated_by text
);

alter table sunday_guides enable row level security;
create policy sunday_guides_read on sunday_guides for select to authenticated using (can_use_sunday());
create policy sunday_guides_staff on sunday_guides for all to authenticated using (is_sunday_staff()) with check (is_sunday_staff());
grant select, insert, update, delete on sunday_guides to authenticated;

-- Who changed it and when, filled in by the database (not by the page).
create or replace function sunday_guides_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  new.updated_by := (select name from team_members where id = current_member_id());
  return new;
end $$;
revoke execute on function sunday_guides_stamp() from public, anon, authenticated;
drop trigger if exists sunday_guides_stamp on sunday_guides;
create trigger sunday_guides_stamp before insert or update on sunday_guides for each row execute function sunday_guides_stamp();

insert into sunday_guides (title, icon, sort, body_md)
select * from (values
('Sunday Morning Open Up', '🌞', 10, $md$The goal of opening up the church is to physically prepare the way for Sunday morning.

## Priorities of the morning
1. Turn on all lights
2. Vacuum entryways
3. Set up booths in MC Central for success
4. Check Aroma360 machines

## Closets
Where you pull supplies from, depending on where you are in the building. The code for all three is **0015**.
- **South wing:** directly to the left of the front desk
- **MC Central:** inside the coffee kitchen, inside the husky
- **Sanctuary:** directly across the hall from the worship green room

**Start all the way in the south and work your way all the way north.**

## South Hall
- **Entryway:** check the trash can and empty it if needed. Check the floors and vacuum or sweep as needed. Check the windows and clean them if needed.
- **Lights:** turn on, set the dimmer to max
- **Trash cans (4 total):** empty if needed
- **Floors:** make sure they're clear and clean (vacuum or sweep as needed)
- **Public bathrooms:** check stock (toilet paper, soap, paper towels) and cleanliness (wipe surfaces, empty trash)

## Breezeway (South to Kids Wing)
- **Floors:** vacuum as needed
- **Windows:** clean if needed

## Kids Wing
- **Lights:** turn on
- **Floors:** vacuum as needed
- **Bathrooms:** check stock and cleanliness

## MC Central
- **Lights:** turn on
- **Floors:** check, and vacuum or sweep as needed
- **Trash cans:** check and empty if needed
- **Public bathrooms:** check stock (toilet paper, soap, paper towels) and cleanliness (wipe surfaces, empty trash)

## South Foyer
- **Lights:** turn on
- **Floors:** check, and vacuum or sweep as needed
- **Trash cans:** check and empty if needed

## Sanctuary
Check all lights:
- Under balcony lights
- Grand Lobby lights
- Grand Lobby foyer lights
- Upstairs Grand Lobby lights
- Balcony lights

## Grand Lobby
- **Trash cans:** check and empty if needed
- **Floors:** check, and vacuum or sweep as needed
- **Grand Lobby bathrooms:** check stock and cleanliness

## Pastor's Green Room
- **Floors:** check, and vacuum or sweep as needed
- **Lamps:** check they work
- **Bathroom:** check stock and cleanliness
- **Trash:** check and empty if needed

## North Foyer
- **Lights:** turn on
- **Floors:** check, and vacuum or sweep as needed
- **Trash cans:** check and empty if needed

## North Wing
- **Lights:** turn on and check all
- **Floors:** check, and vacuum or sweep as needed
- **Windows:** check and clean if needed
- **Trash cans:** check and empty if needed
- **Bathrooms:** check stock and cleanliness
- **Family overflow rooms (both):** turn on lights, check cleanliness
- **Connect rooms:** check and tidy as needed. Turn on lights. Check the trash cans and empty if needed.

## After PSP
Once the altar clears of people, take the silent vacuum from the sanctuary closet and spot vacuum the altar.

Slack Abigail and Jordyn with any feedback for the day!$md$),
('11:00 AM Shift', '🫡', 20, $md$## Team huddle
- The day before, ask the Lord for His heart for the serve team and what He wants to say over them.
- Look over culture before huddle.
- During 1st service, send out the Slack roll call.
- Huddle at 11:00 AM (or once 1st service is out) and build relationship in the Grand Lobby.
  - Ask how they are and about their encounters. Be intentional!
  - We put people first, so take time to see them and check on their hearts.
- Build culture, or empower someone to build culture.
- Have the team check trash and paper towel stock before worship, north to south.
  - Check the trash cans in the balcony.
- Right at 11:30 AM, tell the team to stop what they're doing and send them into worship.

## After worship: assign roles
- Gather the team back in the Grand Lobby.
- Explain the bathroom and window run-through and send them out.

**Run north to south.** The MC Kids bathrooms will be cleared and ready to clean by the time you finish the rest.

- **1–2 serve team:** just do bathrooms.
- **3–6 serve team:** most do bathrooms, the rest do windows north to south.

### Bathroom run-through
- Cleaning caddy is in the closest facilities closet.
- Clean mirrors
- Wipe down counters
- Quick wipe-down of toilets
- Change the small trash cans in the stalls (women's bathroom)
- Restock toilet paper and paper towels. Soap only if it's completely empty.

### Window run-through
- Teal rags and alcohol spray are in the closest facilities closet.
- Every window, north to south.

### Wrap up
- Once everything is done, ask the serve team for feedback.
- Release the 11 AM serve team for the day!

## Lead's role
- Always have Slack on and be ready to walk away to help other departments if needed.
- Silent vacuum the altar before 2nd service starts.
- Check on the nursing mothers room in the sanctuary.
- Do a mule run at least once: pick up trash bags along the outside of the church.
- Check back with the team and run with them as much as you can.
- Be there for your team!$md$),
('1:30 PM Shift', '🤩', 30, $md$## Team huddle
- The day before, ask the Lord for His heart for the serve team and what He wants to say over them.
- Look over culture before huddle.
- During 2nd service, send out the Slack roll call.
- Huddle right at 1:30 PM (or after 2nd service) and build relationship in the Grand Lobby.
  - Ask how they are and about their encounters. Be intentional!
  - We put people first, so take time to see them and check on their hearts.
- Build culture, or empower someone to build culture.

## Assign roles
- **1–2 serve team:** send both to pick up trash in the sanctuary.
- **3–6 serve team:** split the team to pick up trash, straighten chairs and vacuum.
- If you have extra time, do the same in the balcony.
- 2:30–3:00: dismiss the team and ask for any feedback!

## Lead's role
- If you have enough people, run through trash north to south.
  - Check the balcony trash cans.
- Be there for your team!$md$),
('Maintenance Sunday', '🔧', 40, $md$- Turn on the temporary HVAC unit Friday evening.
- Check all temperatures when you come in.
  - If temperatures aren't at 68, Slack the maintenance channel.
  - Walk from the south end to the north end and check every thermostat is set to 68 and cooling for the day.
- Turn off the HVAC unit at the end of the day.
  - Slack the maintenance chat that the unit is off.$md$),
('Who we are', '🧭', 50, $md$## Mission
To take people from corporate encounters with God to daily personal encounters with God.

We are the Levitical priests of this house: the servant leaders who minister to the heart of God by stewarding Mercy Culture in holiness and honor.

## Words over this team
- We GET to be here.
- Finish what you start. It's not that hard.
- You're not here to fill a seat, you're here to fulfill assignment.
- You've been built, so start building!
- Facilities is an airport, not a destination.$md$)
) as v(title, icon, sort, body_md)
where not exists (select 1 from sunday_guides);
