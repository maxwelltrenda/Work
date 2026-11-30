/* ---------- the land map: every land a square plot of its own ground, with its building standing on it ----------
   The ground is pixel art drawn here, once per land, from a seed: each region has its own palette (hedge-green
   marches, burnt grey fells, sunken marsh, snowy crags, the red reach) and each land's name decides what's on it, so
   Old Toll Bridge has its stream and bridge, Hangman's Copse its trees, Emberfall its embers, and no two look alike.
   Buildings are drawn on top: a painted picture when army.json lists one for that building (public/buildings/),
   its icon until then. Only the page uses this; the rules never do. */
const LAND_LOOKS = {
  marches: { base: ['#3a4a2a', '#425332', '#4b5d38', '#35432a'], tuft: '#62793f', plot: ['#5e4a32', '#6b5438'], path: '#7a6142', tree: ['#16220e', '#24371a', '#3a5627'], rock: ['#5a5953', '#7a776d'], water: ['#22414e', '#2d5767', '#4b8394'], hedge: true },
  fells: { base: ['#48423f', '#524b47', '#413b38', '#5b534e'], tuft: '#6b625c', plot: ['#38302e', '#443a37'], path: '#5c4f48', tree: ['#151110', '#241e1c', '#332b28'], rock: ['#5e5651', '#7c726b'], water: ['#2b3842', '#36505c'], ember: ['#b5482b', '#e0742f', '#ffb347'] },
  weald: { base: ['#2e4136', '#35483c', '#293a30', '#3d5144'], tuft: '#557047', plot: ['#4d4a35', '#5a563e'], path: '#635e45', tree: ['#112016', '#1c3122', '#2d4a31'], rock: ['#4a534e', '#5f6a64'], water: ['#1f454d', '#2a5761', '#3f7b85'], marsh: true },
  heights: { base: ['#545962', '#5e636d', '#4b5058', '#676d77'], tuft: '#757c86', plot: ['#41444b', '#4b4f57'], path: '#6d717a', tree: ['#182521', '#22342d', '#33493f'], rock: ['#30343b', '#454b54'], water: ['#2e4757', '#3d5f73'], snow: ['#cdd5dd', '#e0e7ed', '#f4f7f9'] },
  reach: { base: ['#48222a', '#53272f', '#3d1c22', '#602d35'], tuft: '#77343d', plot: ['#361a1d', '#412023'], path: '#5c3134', tree: ['#16070a', '#260c12', '#3a141c'], rock: ['#43302f', '#5a4240'], water: ['#3f0f19', '#5e1622', '#8a2531'], ember: ['#a3202f', '#d83b45', '#ff6b55'] },
};
const LAND_FEATURES = [
  ['water', /bridge|ford|tarn|water|mire|shallow|bog|leech|mill|weep|drown|fen|abbey/i],
  ['bridge', /bridge|ford/i],
  ['trees', /copse|wood|dell|willow|charwood|rotroot|thorn|bracken|heart|cradle|hunter|wolfsbane/i],
  ['rocks', /crag|ridge|peak|cairn|stone|rise|knoll|perch|stair|bone|gallows|spire|stormcaller|pass|gap/i],
  ['ruins', /chapel|abbey|keep|hold|crown|ruin|throne|vigil|gate|barrow|toll|rest/i],
  ['embers', /ember|cinder|soot|burnt|smok|ash|blood|scarlet|crimson|red/i],
  ['snow', /frost|howl|wraith|sky|grave|storm|bone|peak/i],
  ['crater', /moonfall|crater|barrow/i],
  ['field', /field|croft|thistle|bracken|mill|hollow/i],
];
const landArt = {};
function landSeed(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function landRng(seed) { let a = seed; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
// a land's ground as a little picture (40x40 pixels, shown large and crisp), drawn once and kept
function landGround(i) {
  if (landArt[i]) return landArt[i];
  if (typeof document === 'undefined') return '';
  const L = AC().lands[i], R = AC().regions[armyRegionOf(i)] || AC().regions[0], P = LAND_LOOKS[R.id] || LAND_LOOKS.marches;
  const N = 40, rnd = landRng(landSeed(L.n + ':' + i)), pick = a => a[Math.floor(rnd() * a.length)];
  const cv = document.createElement('canvas'); cv.width = cv.height = N;
  const g = cv.getContext('2d');
  const px = (x, y, c) => { if (x >= 0 && y >= 0 && x < N && y < N) { g.fillStyle = c; g.fillRect(x | 0, y | 0, 1, 1); } };
  const blob = (cx, cy, r, cols, edge) => { for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) { const d = x * x + y * y; if (d <= r * r + (edge ? rnd() * r : 0)) px(cx + x, cy + y, d < r * r * 0.35 ? cols[cols.length - 1] : pick(cols.slice(0, -1).length ? cols.slice(0, -1) : cols)); } };
  const has = new Set(LAND_FEATURES.filter(([, re]) => re.test(L.n)).map(([k]) => k));
  if (R.id === 'weald') has.add('water');
  if (R.id === 'fells' || R.id === 'reach') has.add('embers');
  if (R.id === 'heights') { has.add('snow'); has.add('rocks'); }
  if (!has.size) has.add(rnd() < 0.5 ? 'trees' : 'rocks');
  // the ground: smooth noise over the region's colours
  const cell = [];
  for (let y = 0; y < 11; y++) { cell.push([]); for (let x = 0; x < 11; x++) cell[y].push(rnd()); }
  const noise = (x, y) => { const fx = x / 4, fy = y / 4, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
    const a = cell[y0][x0], b = cell[y0][x0 + 1], c = cell[y0 + 1][x0], d = cell[y0 + 1][x0 + 1];
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty; };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const v = noise(x, y) * 0.8 + rnd() * 0.2;
    px(x, y, P.base[Math.min(P.base.length - 1, Math.floor(v * P.base.length))]);
    if (rnd() < 0.05) px(x, y, P.tuft);
  }
  // snow lies in drifts, embers glow in the ash, the marsh has its pools of standing water
  if (has.has('snow')) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (noise(x, y) > 0.62 && rnd() < 0.85) px(x, y, pick(P.snow || ['#d6dde3']));
  if (P.marsh) for (let k = 0; k < 3; k++) blob(4 + rnd() * 32, 4 + rnd() * 32, 2 + (rnd() * 2 | 0), P.water, true);
  // a stream down one side, with a bridge over it if the land has one
  if (has.has('water')) {
    const left = rnd() < 0.5, x0 = left ? 5 + rnd() * 3 : 32 + rnd() * 3, amp = 1.5 + rnd() * 2, f = 0.15 + rnd() * 0.1, w = 3 + (rnd() * 2 | 0);
    for (let y = 0; y < N; y++) { const cx = x0 + Math.sin(y * f + rnd() * 0.2) * amp; for (let x = -w; x <= w; x++) px(cx + x, y, Math.abs(x) >= w - 0.5 ? P.water[0] : x === -1 && y % 5 === 0 ? P.water[2] || P.water[1] : P.water[1]); }
    if (has.has('bridge')) { const by = 18 + (rnd() * 6 | 0); for (let y = by; y < by + 4; y++) for (let x = (left ? 0 : 28); x < (left ? 13 : 40); x++) px(x, y, (x + y) % 3 ? '#6b5236' : '#4e3a25'); }
  }
  // a field of furrows in a corner
  if (has.has('field')) { const fx = rnd() < 0.5 ? 1 : 26, fy = rnd() < 0.5 ? 1 : 27; for (let y = fy; y < fy + 11; y++) for (let x = fx; x < fx + 12; x++) px(x, y, y % 3 === 0 ? P.path : P.plot[(x + y) % 2]); }
  // the cleared plot in the middle where the building stands, and a path to it
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const d = ((x - 20) / 13) ** 2 + ((y - 22) / 10) ** 2;
    if (d < 1 - rnd() * 0.15) px(x, y, P.plot[(x * 7 + y * 3) % 5 === 0 ? 1 : 0]);
  }
  const pathFromLeft = rnd() < 0.5;
  for (let y = 30; y < N; y++) { const x = 20 + (pathFromLeft ? -1 : 1) * (y - 30) * 0.7; for (let k = -1; k <= 1; k++) px(x + k, y, k ? P.path : P.plot[1]); }
  // things round the edge, never in the middle: hedges, trees, rocks, old stones, embers, a crater
  const edgeSpot = () => { for (let k = 0; k < 30; k++) { const x = 2 + rnd() * 36, y = 2 + rnd() * 36; if (((x - 20) / 15) ** 2 + ((y - 22) / 12) ** 2 > 1.1) return [x | 0, y | 0]; } return [3, 3]; };
  if (P.hedge) { for (let x = 0; x < N; x++) if (rnd() < 0.9) { px(x, 0, P.tree[1]); px(x, 1, rnd() < 0.7 ? P.tree[2] : P.tree[1]); if (rnd() < 0.4) px(x, 2, P.tree[0]); } }
  const tree = (x, y, r) => { for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const d = dx * dx + dy * dy; if (d > r * r + rnd() * r) continue; px(x + dx, y + dy, d > (r - 1) * (r - 1) ? P.tree[0] : dx + dy < -r * 0.5 ? P.tree[2] : P.tree[1]); } px(x, y + r + 1, P.tree[0]); };
  if (has.has('trees')) for (let k = 0; k < 7 + (rnd() * 4 | 0); k++) { const [x, y] = edgeSpot(); tree(x, y, 2 + (rnd() < 0.5 ? 1 : 0)); }
  else if (rnd() < 0.6) for (let k = 0; k < 2; k++) { const [x, y] = edgeSpot(); tree(x, y, 2); }
  if (has.has('rocks')) for (let k = 0; k < 4 + (rnd() * 3 | 0); k++) { const [x, y] = edgeSpot(); blob(x, y, 1 + (rnd() * 2 | 0), P.rock, true); px(x - 1, y - 1, '#8a8780'); }
  if (has.has('ruins')) { const [x, y] = edgeSpot(); const len = 5 + (rnd() * 4 | 0); for (let k = 0; k < len; k++) { px(x + k, y, P.rock[1]); if (rnd() < 0.6) px(x + k, y - 1, P.rock[0]); } for (let k = 0; k < 4; k++) px(x, y + k, P.rock[1]); }
  if (has.has('crater')) { const [x, y] = edgeSpot(); for (let a = 0; a < 6.3; a += 0.25) px(x + Math.cos(a) * 3.5, y + Math.sin(a) * 2.5, P.rock[0]); blob(x, y, 2, [P.plot[0], P.plot[0]]); }
  if (has.has('embers') && P.ember) for (let k = 0; k < 26; k++) { const [x, y] = edgeSpot(); px(x, y, pick(P.ember)); if (rnd() < 0.3) px(x + 1, y, P.ember[0]); }
  return (landArt[i] = cv.toDataURL());
}
const BUILDING_ART = () => (C.army && C.army.art) || {};
// a building on its plot: its painted picture when there is one, its icon until then; grander at higher tiers
function landBuilding(b, t) {
  const src = BUILDING_ART()[b.id], scale = 0.7 + 0.06 * (t - 1);
  return src ? `<img class="lt-art" src="${esc(src)}" alt="" style="--sc:${scale}">` : `<span class="lt-ic emo" style="--sc:${scale}">${b.i}</span>`;
}
function landTile(i) {
  const sp = armyLands()[i], L = AC().lands[i], bg = `style="background-image:url(${landGround(i)})"`;
  if (!sp) return `<button class="land-tile empty" data-act="army-spot" data-l="${i}" ${bg}><span class="lt-name">${esc(L.n)}</span><span class="lt-build">＋ Build</span></button>`;
  const b = armyBld(sp.b); if (!b) return '';
  const pips = Array.from({ length: 6 }, (_, k) => `<i class="${k < sp.t ? 'on' : k < armyTierCap() ? '' : 'locked'}"></i>`).join('');
  const cap = crewCap(sp), crew = cap && (sp.c | 0) < cap ? `<small class="lt-want">crew ${sp.c | 0}/${cap}</small>` : '';
  return `<button class="land-tile t${sp.t}" data-act="army-spot" data-l="${i}" ${bg} aria-label="${esc(L.n)}: ${esc(tierName(b, sp.t))}"><span class="lt-name">${esc(L.n)}</span>${landBuilding(b, sp.t)}
    <span class="lt-foot"><b>${esc(tierName(b, sp.t))}</b><span class="al-pips">${pips}</span>${crew}</span></button>`;
}
function landNextTile(next) {
  const pw = armyPower(), short = pw < next.power, poor = state.coins < next.cost;
  return `<div class="land-tile next" style="background-image:url(${landGround(next.i)})"><span class="lt-name">${esc(next.n)}</span><span class="lt-flag emo">🚩</span>
    <span class="lt-foot"><small>${short ? `Needs ${fmtN(next.power)} Power` : `${fmtN(next.cost)} coins`}</small>
    <button class="btn small${!short && !poor ? ' sun' : ''}" data-act="army-land" ${short || poor ? 'disabled' : ''}>Buy</button></span></div>`;
}
const landFogTile = i => `<div class="land-tile fog" style="background-image:url(${landGround(i)})" aria-hidden="true"><span class="lt-name">${esc(AC().lands[i].n)}</span></div>`;
