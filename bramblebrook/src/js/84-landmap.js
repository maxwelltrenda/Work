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
// each region builds in its own way (ash and char in the Fells, moss in the Weald, snow on the Heights...): a row of the
// sheet per region, the same cells in each (army.json "art": { rows, regionRow })
const bldRow = region => { const A = BUILDING_ART(); return (A && A.regionRow && A.regionRow[region]) || 0; };
const bldVars = (i, region) => `--i:${i};--n:${BUILDING_ART().n};--row:${bldRow(region)};--rows:${BUILDING_ART().rows || 1}`;
const regionOfLand = i => (AC().regions[armyRegionOf(i)] || {}).id || '';
// a building's picture at any size: the drawing when there is one, its icon until then
function bldPic(b, size, t = 1, region = '') {
  const i = bldCell(b, t);
  return i != null ? `<span class="bld-pic" style="${bldVars(i, region)};--s:${size}px" aria-hidden="true"></span>` : `<span class="emo" style="--s:${size}px">${b.i}</span>`;
}
// a building on its square: a touch grander at higher tiers
function landBuilding(b, t, region = '') {
  const i = bldCell(b, t), scale = 0.9 + 0.03 * (t - 1);
  return i != null ? `<span class="lp-art bld-pic" style="${bldVars(i, region)};--sc:${scale}" aria-hidden="true"></span>` : `<span class="lp-ic emo" style="--sc:${scale}">${b.i}</span>`;
}
function landPlot(i) {
  const lands = armyLands(), L = AC().lands[i];
  const at = `style="--c:${i % armyPer() % 5};--r:${Math.floor(i % armyPer() / 5)}"`;
  // not yours yet: the next one to buy carries its price; the rest are locked
  if (i >= lands.length) {
    const next = armyNextLand();
    if (next && next.i === i) {
      const ok = armyPower() >= next.power && state.coins >= next.cost;
      return `<button class="land-plot buy${ok ? ' ok' : ''}" ${at} data-act="land-buy" aria-label="${esc(L.n)}: buy this land">
        <span class="lp-flag">🚩</span><span class="lp-tag">Buy</span></button>`;
    }
    return `<div class="land-plot fog" ${at} aria-hidden="true"><span class="lp-lock">🔒</span></div>`;
  }
  const sp = lands[i];
  if (!sp) return `<button class="land-plot empty" ${at} data-act="army-spot" data-l="${i}" aria-label="${esc(L.n)}: build here"><span class="lp-plus">＋</span><span class="lp-tag">Build</span></button>`;
  const b = armyBld(sp.b); if (!b) return '<div class="land-plot fog"></div>';
  return `<button class="land-plot t${sp.t}" ${at} data-act="army-spot" data-l="${i}" aria-label="${esc(L.n)}: ${esc(tierName(b, sp.t))}, tier ${sp.t}">${landBuilding(b, sp.t, regionOfLand(i))}<span class="lp-lv${sp.t >= 6 ? ' max' : ''}">${sp.t >= 6 ? '★' : sp.t}</span></button>`;
}
// the next land, from its flag: what it's called, what it costs, and Buy (or what's missing)
function landBuySheet() {
  const next = armyNextLand(); if (!next) return;
  const pw = armyPower(), short = pw < next.power, poor = state.coins < next.cost;
  openSheet(`<div class="sheet-head"><span class="emo" style="--s:40px">🚩</span><div><h2>${esc(next.n)}</h2><p class="muted">${esc(AC().regions[armyRegionOf(next.i)].n)}</p></div></div>
    <div class="rw-row"><span class="tip-tag"><span class="coin"></span> ${fmtN(next.cost)} coins</span>${next.power ? `<span class="tip-tag">⚔️ ${fmtShort(might(next.power))} Power</span>` : ''}</div>
    ${short ? `<p class="sub">You have ${fmtN(pw)} Power. Raise and upgrade buildings to grow it.</p>` : poor ? `<p class="sub">You have ${fmtN(state.coins)} coins.</p>` : ''}
    <div class="sheet-btns"><button class="btn small ghost" data-act="sheet-close">Not now</button><button class="gbtn gold" data-act="army-land" ${short || poor ? 'disabled' : ''}>🚩 Buy</button></div>`);
}
// the air over a land, like the village's: fog drifting across and something in it that belongs to the region (fireflies in
// the Marches and the Weald, embers over the Ashen Fells and the Red Moon Reach, snow on the Heights). Only the page draws it.
const LAND_MOTES = { marches: 'fly', weald: 'fly', fells: 'ember', reach: 'ember', heights: 'snow' };
function landAir(region) {
  const kind = LAND_MOTES[region] || 'fly';
  const motes = Array.from({ length: kind === 'snow' ? 22 : 12 }, (_, i) => `<i class="lm ${kind}" style="--mx:${(i * 41 + 7) % 98};--my:${(i * 29 + 13) % 92};--md:${(kind === 'snow' ? 9 : 6) + (i * 3) % 7}s;--ml:-${(i * 1.3) % 8}s"></i>`).join('');
  return `<div class="land-air" aria-hidden="true"><div class="vs-fog"></div><div class="vs-fog two"></div>${motes}</div>`;
}
// one region: its land with ten squares, then what's next to buy there
function landRegion(r) {
  const R = AC().regions[r], per = armyPer(), from = r * per, lands = armyLands(), next = armyNextLand();
  const row = landRow(R);
  let plots = '';
  for (let i = from; i < from + per && i < AC().lands.length; i++) plots += landPlot(i);
  let buy = '';
  // the next land's square carries its price; this line only says why it can't be bought yet
  if (next && armyRegionOf(next.i) === r) {
    const pw = armyPower();
    if (pw < next.power) buy = `<div class="land-next"><span>🔒 <b>${esc(next.n)}</b> needs <b>${fmtShort(might(next.power))}</b> ⚔️ Power · you have ${fmtShort(might(pw))}</span></div>`;
    else if (state.coins < next.cost) buy = `<div class="land-next"><span>🔒 <b>${esc(next.n)}</b> costs <b>${fmtN(next.cost)}</b> coins · you have ${fmtN(state.coins)}</span></div>`;
  }
  const owned = Math.max(0, Math.min(per, lands.length - from));
  return `<div class="label">${esc(R.n)} <span class="muted">· ${owned}/${per}</span></div>
    ${owned ? '' : `<p class="sub army-blurb">${esc(R.blurb)}${R.power ? ` Opens at ${fmtShort(might(R.power))} Power.` : ''}</p>`}
    <div class="region-land land-${R.id}${row != null ? ' painted' : ''}"${row != null ? ` style="--li:${row};--ln:${LAND_ART().n}"` : ''}><div class="land-plots">${plots}</div>${landAir(R.id)}</div>${buy}`;
}
