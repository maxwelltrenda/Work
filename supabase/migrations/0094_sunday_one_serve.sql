-- Sunday is one long serve now (6:30 AM start). The 11 AM and 1:30 PM shift guides become one
-- "Sunday Serve" guide. [[The day]] shows the run of the day from the app.
update sunday_guides set title = 'Sunday Serve', icon = '🫡', sort = 20, body_md = $g$
One serve for the whole Sunday. We start at **6:30 AM** and follow the run of the day below. It's the same list as in the app, so if a lead changes the day, this changes too.

## The day
[[The day]]

## Before Sunday (leads)
- The day before, ask the Lord for His heart for the serve team and what He wants to say over them.
- Look over culture before the huddle.
- Send out the Slack roll call.

## 6:30 AM: Building Check
- Open the building. Follow the **Sunday Morning Open Up** guide, south to north.
- After PSP, once the altar clears, spot vacuum the altar with the silent vacuum from the sanctuary closet.

## Build Culture
- Gather in the Grand Lobby and build relationship.
  - Ask how they are and about their encounters. Be intentional!
  - We put people first, so take time to see them and check on their hearts.
- Build culture, or empower someone to build culture.
- When it's time for worship, have everyone stop what they're doing and go worship.

## Building checks
**Run north to south.** The MC Kids bathrooms will be cleared and ready by the time you finish the rest.

- Check trash and paper towel stock, including the balcony trash cans.
- **1–2 people:** just do bathrooms.
- **3–6 people:** most do bathrooms, the rest do windows.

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

## Staff list
Staff gives the list of objectives for the day. Split the team across them.

## Lunch and Team Huddle
Lunch, culture, teaching and conversation together.

## Sanctuary reset
- **1–2 people:** pick up trash in the sanctuary.
- **3–6 people:** split up to pick up trash, straighten chairs and vacuum.
- If there's time, do the same in the balcony.

## End of the day
- Finish the last items on the day (South flip for MCE, kids to north, lights out).
- Ask the team for feedback, then release them. Thank them!

## Lead's role
- Always have Slack on and be ready to help other departments.
- Check on the nursing mothers room in the sanctuary.
- Do a mule run at least once: pick up trash bags along the outside of the church.
- Run with the team as much as you can.
- Be there for your team!
$g$ where id = 2;

delete from sunday_guides where id = 3;
