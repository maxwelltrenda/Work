/* ---------- the land map: each region is one piece of land with ten squares marked on it ----------
   A region's land is one wide picture (army.json "landArt", one per region, painted by Max) with its ten plots laid
   out on it in two rows of five; until the picture exists the region's ground is a plain wash of its colours. Each
   owned square shows its building (army.json "art", one picture per building, else its icon) and its tier; squares
   not yet bought are faint outlines; tap a square to see or build on it. Only the page uses this; the rules never do. */
// the lands' pictures: one sheet (lands.png), a region per row, army.json "landArt": { n, map: { region: row } }. Each is drawn
// on a grid with its ten plots cleared at fixed places (tools/compose_lands.py), so the squares sit exactly on them.
const LAND_ART = () => (C.army && C.army.landArt) || null;
const landRow = R => { const A = LAND_ART(); return A && A.map && A.map[R.id] != null ? A.map[R.id] : null; };
// the buildings' pictures: one sheet (buildings.png), a square cell per building, army.json "art": { n, map: { id: cell } };
// a building drawn in stages maps the tier each drawing starts at to its cell ({ "1": 0, "4": 11, "6": 16 }), so it
// grows grander as it climbs and is grandest fully upgraded
const BUILDING_ART = () => (C.army && C.army.art) || null;
function bldCell(b, t = 1) {
  const A = BUILDING_ART(), c = A && A.map ? A.map[b.id] : null;
  if (c == null || typeof c === 'number') return c;
  let cell = null;
  for (const [from, i] of Object.entries(c)) if (+from <= t && (cell === null || +from >= cell[0])) cell = [+from, i];
  return cell ? cell[1] : null;
}
// a building's picture at any size: the drawing when there is one, its icon until then
function bldPic(b, size, t = 1) {
  const i = bldCell(b, t);
  return i != null ? `<span class="bld-pic" style="--i:${i};--n:${BUILDING_ART().n};--s:${size}px" aria-hidden="true"></span>` : `<span class="emo" style="--s:${size}px">${b.i}</span>`;
}
// a building on its square: a touch grander at higher tiers
function landBuilding(b, t) {
  const i = bldCell(b, t), scale = 0.78 + 0.044 * (t - 1);
  return i != null ? `<span class="lp-art bld-pic" style="--i:${i};--n:${BUILDING_ART().n};--sc:${scale}" aria-hidden="true"></span>` : `<span class="lp-ic emo" style="--sc:${scale}">${b.i}</span>`;
}
function landPlot(i) {
  const lands = armyLands(), L = AC().lands[i];
  const at = `style="--c:${i % armyPer() % 5};--r:${Math.floor(i % armyPer() / 5)}"`;
  if (i >= lands.length) return `<div class="land-plot fog" ${at} aria-hidden="true"></div>`;
  const sp = lands[i];
  if (!sp) return `<button class="land-plot empty" ${at} data-act="army-spot" data-l="${i}" aria-label="${esc(L.n)}: build here"><span class="lp-plus">＋</span></button>`;
  const b = armyBld(sp.b); if (!b) return '<div class="land-plot fog"></div>';
  const cap = crewCap(sp), want = cap && (sp.c | 0) < cap;
  const pips = Array.from({ length: 6 }, (_, k) => `<i class="${k < sp.t ? 'on' : ''}"></i>`).join('');
  return `<button class="land-plot t${sp.t}${want ? ' want' : ''}" ${at} data-act="army-spot" data-l="${i}" aria-label="${esc(L.n)}: ${esc(tierName(b, sp.t))}, tier ${sp.t}">${landBuilding(b, sp.t)}<span class="lp-pips">${pips}</span></button>`;
}
// one region: its land with ten squares, then what's next to buy there
function landRegion(r) {
  const R = AC().regions[r], per = armyPer(), from = r * per, lands = armyLands(), next = armyNextLand();
  const row = landRow(R);
  let plots = '';
  for (let i = from; i < from + per && i < AC().lands.length; i++) plots += landPlot(i);
  let buy = '';
  if (next && armyRegionOf(next.i) === r) {
    const pw = armyPower(), short = pw < next.power, poor = state.coins < next.cost;
    buy = `<div class="land-next"><span>🚩 Next: <b>${esc(next.n)}</b> · ${short ? `needs ${fmtN(next.power)} Power (you have ${fmtN(pw)})` : `${fmtN(next.cost)} coins`}</span>
      <button class="btn small${!short && !poor ? ' sun' : ''}" data-act="army-land" ${short || poor ? 'disabled' : ''}>Buy</button></div>`;
  }
  const owned = Math.max(0, Math.min(per, lands.length - from));
  return `<div class="label">${esc(R.n)} <span class="muted">· ${owned}/${per}</span></div>
    ${owned ? '' : `<p class="sub army-blurb">${esc(R.blurb)}${R.power ? ` Opens at ${fmtN(R.power)} Power.` : ''}</p>`}
    <div class="region-land land-${R.id}${row != null ? ' painted' : ''}"${row != null ? ` style="--li:${row};--ln:${LAND_ART().n}"` : ''}><div class="land-plots">${plots}</div></div>${buy}`;
}
