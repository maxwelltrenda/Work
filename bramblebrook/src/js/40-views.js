/* ---------- views ---------- */
const SUBS = {
  farm: [['fields', 'Fields'], ['orchard', 'Orchard'], ['animals', 'Animals'], ['pets', 'Pets']],
  wilds: [['explore', 'Explore'], ['mine', 'Mine'], ['stair', 'Lantern Stair']],
  make: [['workshop', 'Workshop'], ['favs', 'Favorites'], ['kitchen', 'Kitchen'], ['bench', 'Bench'], ['cellar', 'Cellar']],
  town: [['village', 'Your village'], ['people', 'People'], ['hands', 'Farmhands'], ['army', 'Army'], ['war', 'War'], ['warshop', 'War shop'], ['yard', 'Training yard'], ['boss', 'Village boss'], ['inn', 'Inn'], ['shops', 'Shops'], ['board', 'Board'], ['mail', 'Mail']],
  bag: [['sheet', 'Character'], ['items', 'Bag'], ['perks', 'Perks'], ['feats', 'Feats'], ['almanac', 'Almanac'], ['bestiary', 'Bestiary'], ['settings', 'Settings']],
  market: [['sell', 'Sell'], ['shops', 'Shops']],
};
// the parts of a place that show as sub-tabs: the Village page shows its three; a part of the town opened from a tile shows alone
const visibleSubs = t => {
  const all = (SUBS[t] || []).filter(([id]) => subOn(t, id));
  if (t !== 'town') return all;
  if (curNav() === 'village') return all.filter(([id]) => VILLAGE_SUBS.includes(id));
  const cur = state.sub && state.sub.town;
  return all.filter(([id]) => id === cur && !VILLAGE_SUBS.includes(id) && id !== 'shops');
};
function sub(t) {
  const list = visibleSubs(t);
  if (!list.length) return '';
  const want = state.sub[t];
  return list.some(([id]) => id === want) ? want : list[0][0];
}
function subtabs(t, dots = {}) {
  const list = visibleSubs(t);
  if (list.length < 2) return '';
  return `<div class="subtabs" role="tablist">${list.map(([id, n]) => {
    const fresh = isNew(`${t}:${id}`);
    return `<button class="subtab" data-act="sub" data-tab="${t}" data-sub="${id}" aria-pressed="${sub(t) === id}">${n}${dots[id] || fresh ? `<span class="dot${fresh && !dots[id] ? ' new' : ''}"></span>` : ''}</button>`;
  }).join('')}</div>`;
}
const lockedCard = (title, unlockId) => `<div class="card locked-card"><h2>${esc(title)}</h2><p>${esc(unlockHint(unlockId))}</p></div>`;
// "2/3 Crayfish": when you're short it's a button that tracks the item in the corner (Max: needs are trackable)
// an ingredient: tap it for how to get it (and Track it, when you're short)
const needChip = (id, n, f = '') => {
  const at = `data-act="need" data-id="${id}" data-n="${n}"${f ? ` data-for="${f}"` : ''}`;
  return have(id) >= n ? `<button class="chip trk-chip" ${at}>${pic(id, 20)} ${fmtN(have(id))}/${fmtN(n)} ${esc(itemName(id))}</button>`
    : `<button class="chip short trk-chip" ${at}>${pic(id, 20)} ${fmtN(have(id))}/${fmtN(n)} ${esc(itemName(id))} <span class="need-trk">📌</span></button>`;
};
const progressBar = (a, b) => `<span class="bar"><i style="--p:${b ? clamp(a / b, 0, 1).toFixed(3) : 0}"></i></span>`;

function storyBanner() {
  const st = storyStatus();
  if (st.kind === 'end') return '';
  const extra = st.want ? `<div class="row">${Object.entries(st.want).map(([id, n]) => chip(id, `${Math.min(have(id), n)}/${n}`, have(id) >= n ? '' : 'short')).join('')}</div>`
    : st.progress ? `<div class="row" style="gap:10px"><span class="num" style="font-size:13px">${fmtN(st.progress[0])}/${fmtN(st.progress[1])}</span><span style="flex:1">${progressBar(st.progress[0], st.progress[1])}</span></div>` : '';
  return `<button class="story" data-act="story"><span class="label">${st.kind === 'begin' ? 'Next chapter' : st.kind === 'queue' ? 'Story' : 'Main story'}</span>
    <b>${esc(st.title)}</b><p>${esc(st.text)}</p>${extra}<span class="go">${esc(st.btn)}</span></button>`;
}

/* ---- Farm ---- */
function viewFarm() {
  const s = sub('farm');
  const dots = { orchard: orchardReady() > 0, animals: animalsReady() > 0, pets: petsReady() > 0 };
  const head = `<div class="view-head"><h1>Your farm</h1></div>${subtabs('farm', dots)}`;
  if (s === 'orchard') return head + (unlocked('orchard') ? viewOrchard() : lockedCard('The orchard', 'orchard'));
  if (s === 'animals') return head + viewAnimals();
  if (s === 'pets') return head + viewPets();
  return head + storyBanner() + viewFields();
}
function plotHTML(p, i) {
  if (!p.crop) return `<button class="plot empty" data-act="plot" data-i="${i}" aria-label="Empty plot ${i + 1}. Sow ${esc(itemName(state.seed))}"><span class="plot-empty">Sow</span></button>`;
  const q = plotState(p);
  return `<button class="plot${q.ready ? ' ready' : ''}" data-act="plot" data-i="${i}" data-plot="${i}" style="--g:${q.g.toFixed(3)}" data-stage="${q.stage}" aria-label="${esc(itemName(p.crop))}: ${q.ready ? 'ready' : fmtT(q.left / 1000) + ' left'}">
    ${stagePic(p.crop, q.stage, 40)}${p.tonic && !q.ready ? '<span class="plot-tonic" aria-hidden="true">🧪</span>' : ''}<span class="plot-label">${q.ready ? 'Ready' : fmtT(q.left / 1000)}</span><span class="plot-bar"><i></i></span></button>`;
}
function viewFields() {
  const fl = lvl('farming');
  const ready = state.plots.filter(p => p.crop && p.ready <= now()).length;
  const empty = state.plots.filter(p => !p.crop).length;
  const hN = perkCount('harvestall'), sN = perkCount('sowall');
  const seed = I.crop[state.seed];
  const open = I.crops.filter(cropOpen);
  const next = I.crops.find(c => !cropOpen(c) && !c.flag);
  const packets = open.concat(next ? [next] : []).map(c => {
    const it = I.items[c.id], locked = !cropOpen(c);
    return `<button class="packet${locked ? ' locked' : ''}" style="--h:${c.h}" ${locked ? 'disabled' : `data-act="seed" data-id="${c.id}"`} aria-pressed="${state.seed === c.id}">
      <span class="band">${esc(it.n)}</span><span class="pic">${pic(c.id, 40)}</span>
      <span class="facts">${locked ? `<span>Farming Lv ${c.lvl}</span><span>&nbsp;</span>` : `<span>Grows ${fmtT(c.grow * growFactor())}</span>${c.grow * growFactor() >= 3600 ? `<span class="ready-at">Ready ${clockAt(now() + c.grow * growFactor() * 1000)}</span>` : ''}<span>Seed ${seedCost(c)}c</span><span>Sells ${priceOf(c.id)}c</span>`}</span></button>`;
  }).join('');
  const ups = Object.entries(C.core.upgrades).map(([k, u]) => {
    const tier = state.upgrades[k], next = u.tiers[tier], cur = u.tiers[tier - 1];
    return `<div class="upgrade">${pic(next ? next.item : cur.item, 32)}<div class="what"><b>${esc(u.n)}${cur ? `: ${esc(itemName(cur.item))}` : ''}</b>
      <small>${cur ? esc(u.desc.replace('{pct}', cur.pct)) : 'None yet'}${next ? ` · next: ${esc(itemName(next.item))}` : ''}</small></div>
      ${next ? `<button class="btn small" data-act="install" data-id="${k}" ${have(next.item) ? '' : 'disabled'}>Install</button>` : '<span class="chip plain">Best</span>'}</div>`;
  }).join('');
  // the one-tap buttons first (Max: at the top, not under the plots)
  return `
    <div class="farm-actions">
      ${perkRank('harvestall') ? `<button class="btn" data-act="harvest-all" ${ready ? '' : 'disabled'}>${hN === Infinity ? 'Harvest all' : `Harvest ${hN}`}${ready ? ` (${Math.min(ready, hN)})` : ''}</button>` : ''}
      ${perkRank('sowall') ? `<button class="btn ghost" data-act="sow-all" ${empty ? '' : 'disabled'}>Sow ${Math.min(empty, sN) || ''} ${esc(itemName(seed.id))}${empty ? ` · ${Math.min(empty, sN) * seedCost(seed)}c` : ''}</button>` : ''}
    </div>
    ${have('tonic') ? (() => { const tn = tonicTargets(), growing = state.plots.some(p => p.crop && p.ready > now());
      return `<button class="btn sun" data-act="tonic" ${tn ? '' : 'disabled'}>${pic('tonic', 24)} ${tn ? `Use Grow Tonic (${have('tonic')}) · halves ${plural(tn, 'crop')}` : growing ? `Grow Tonic (${have('tonic')}) · already working: sow again for another` : `Grow Tonic (${have('tonic')}) · sow first`}</button>`; })() : ''}
    ${fieldDrinkBar()}
    <div><div class="label">Seed packets</div><div class="packets">${packets}</div></div>
    <div class="plots">${state.plots.map(plotHTML).join('')}</div>
    ${featureOn('upgrades') ? `<div class="card"><h2>Farm improvements</h2><div class="upgrades">${ups}</div>
      <div class="row between"><span class="chip plain">🟫 ${state.plots.length}/${C.core.plots.max} plots</span>${state.plots.length < C.core.plots.max ? '<button class="btn small ghost" data-act="go" data-tab="market" data-sub="shops">Buy plots ›</button>' : ''}</div></div>` : ''}`;
}
function tickFarm() {
  let changed = false;
  $$('[data-plot]').forEach(el => {
    const p = state.plots[+el.dataset.plot];
    if (!p || !p.crop) return;
    const q = plotState(p);
    if ((q.ready && !el.classList.contains('ready')) || String(q.stage) !== el.dataset.stage) { changed = true; return; }
    el.style.setProperty('--g', q.g.toFixed(3));
    const lb = el.querySelector('.plot-label');
    const label = q.ready ? 'Ready' : fmtT(q.left / 1000);
    if (lb.textContent !== label) lb.textContent = label;
  });
  if (changed) renderView();
}
const orchardReady = () => state.orchard.filter(s => s && treeState(s).ready).length;
const animalsReady = () => I.animals.filter(a => animalState(a).ready > 0).length;
function viewOrchard() {
  const slots = state.orchard.map((s, i) => {
    if (!s) return `<button class="tree empty" data-act="tree-slot" data-i="${i}"><span style="font-size:26px">＋</span><b>Plant a tree</b><small>Empty spot</small></button>`;
    const q = treeState(s);
    return `<button class="tree${q.ready ? ' ready' : ''}" data-act="tree" data-i="${i}">${pic(s.tree, 40)}<b>${esc(q.t.n)}</b>
      <small>${q.ready ? `${q.ready * q.t.yield} ready` : `next in ${fmtT(q.next)}`}</small></button>`;
  }).join('');
  const more = state.orchard.length < (C.core.orchardMax || 0) ? `<div class="store-item"><span class="emo" style="--s:32px">🌳</span><div class="what"><b>Clear another spot</b><small>${state.orchard.length}/${C.core.orchardMax} spots</small></div>
    <button class="btn small" data-act="orchard-buy" ${state.coins >= orchardSpotCost() ? '' : 'disabled'}>${fmtC(orchardSpotCost())}</button></div>` : '';
  return `<div class="card"><div class="row between"><h2>Orchard</h2><button class="btn small" data-act="harvest-trees" ${orchardReady() ? '' : 'disabled'}>Pick all</button></div>
    <div class="trees">${slots}</div>${more}</div>`;
}
// one heart per animal: tap each to pet it (once a day each)
function petRowHTML(a) {
  const n = animalRec(a.id).n, done = pettedIdx(a.id);
  const dots = Array.from({ length: n }, (_, i) => done.includes(i)
    ? `<span class="pet-dot done" aria-label="${esc(a.one)} ${i + 1}, petted today">${critter('animal:' + a.id, a.i, 34)}<small>♥</small></span>`
    : `<button class="pet-dot" data-act="pet-one" data-id="${a.id}" data-i="${i}" aria-label="Pet ${esc(a.one.toLowerCase())} ${i + 1}">${critter('animal:' + a.id, a.i, 34)}</button>`).join('');
  const whole = done.length < n && perkRank('petall') >= 1 ? `<button class="btn small sun" data-act="pet-pen" data-id="${a.id}">Pet all ${n - done.length}</button>` : '';
  return `<div class="pet-row"><div class="row between"><span class="sub">${done.length >= n ? 'All petted today' : `Pet each one · ${done.length}/${n}`}</span>${whole}</div><div class="pet-dots">${dots}</div></div>`;
}
function viewAnimals() {
  const cards = I.animals.map(a => {
    if (!unlocked(a.unlock)) return `<div class="card locked-card pen"><span class="big" style="filter:grayscale(1)">${critter('animal:' + a.id, a.i, 64)}</span><div><b>${esc(a.n)}</b><p class="sub">${esc(unlockHint(a.unlock))}</p></div></div>`;
    const s = animalState(a);
    return `<div class="card pen"><span class="big" aria-hidden="true">${critter('animal:' + a.id, a.i, 64)}</span>
      <div class="pen-head"><b>${esc(a.home)}</b><span class="chip plain">${s.rec.n}/${a.max} ${esc(a.n.toLowerCase())}</span></div>
      <div style="display:grid;gap:8px">
        <p class="sub">Each makes ${pic(a.produce, 18)} ${esc(itemName(a.produce))} every ${fmtT(a.every)}. ${s.rec.n ? (s.ready ? `<b>${s.ready} ready.</b>` : `Next in ${fmtT(s.next)}.`) : ''}</p>
        <div class="row"><button class="btn small" data-act="collect" data-id="${a.id}" ${s.ready ? '' : 'disabled'}>Collect${s.ready ? ` ${s.ready}` : ''}</button>
        <button class="btn small ghost" data-act="buy-animal" data-id="${a.id}" ${s.rec.n < a.max && state.coins >= animalCost(a) ? '' : 'disabled'}>${s.rec.n < a.max ? `Buy ${esc(a.one.toLowerCase())} · ${fmtC(animalCost(a))}` : 'Pen full'}</button></div>
        ${s.rec.n ? petRowHTML(a) : ''}
      </div></div>`;
  }).join('');
  const anyAnimals = I.animals.some(a => animalRec(a.id).n);
  const allDone = I.animals.every(a => !animalRec(a.id).n || pettedToday(a.id));
  // one animal at a time; Animal Whisperer pets a whole pen (rank 1), then everyone (rank 2). The locked button says where.
  const rank = perkRank('petall');
  const petAll = !anyAnimals ? '' : rank >= 2
    ? `<button class="btn ${allDone ? 'ghost' : 'sun'} wide" data-act="pet" ${allDone ? 'disabled' : ''}>${allDone ? 'Everyone has been petted today' : 'Pet everyone (once a day, bonus goods)'}</button>`
    : allDone ? '' : `<button class="btn ghost wide" data-act="pet">🔒 ${rank ? 'Pet everyone in one tap · Animal Whisperer rank 2' : 'Pet a whole pen in one tap · Animal Whisperer perk'}</button>`;
  return `${petAll}
    ${animalsReady() > 1 ? '<button class="btn wide" data-act="collect-all">Collect everything</button>' : ''}${cards}`;
}

/* ---- Wilds ---- */
function viewWilds() {
  const s = sub('wilds');
  const head = `<div class="view-head"><h1>The wilds</h1></div>${subtabs('wilds')}`;
  if (s === 'mine') return head + (unlocked('mine') ? viewMine() : lockedCard('The Mine', 'mine'));
  if (s === 'stair') return head + viewStair();
  return head + viewExplore();
}
function staminaLine() {
  const s = state.stamina, max = maxStamina(), cap = bankCap(), bank = state.bank || 0;
  const next = staminaIdle() ? '' : ` · +1 in ${fmtT((regenMs() - (now() - state.staminaAt)) / 1000)}`;
  return `${fmtN(Math.max(0, s) + bank)} stamina${cap && bank ? ` · ${fmtN(bank)} of it saved in your bed` : ''}${next}`;
}
function viewExplore() {
  const at = placeOpenId();
  if (at) return viewPlace(I.area[at]);
  if (!areaOpen(I.area[state.area])) state.area = 'meadow';
  const cards = I.areas.map(x => {
    const open = areaOpen(x), r = placeRec(x.id);
    const lockText = !unlocked(x.unlock) ? 'Story' : `Foraging Lv ${x.lvl}`;
    const drops = Object.keys(x.drops).filter(k => k !== 'none').map(k => state.seen[k] ? `<span title="${esc(itemName(k))}">${pic(k, 24)}</span>` : '<span class="unknown" title="Not found yet">?</span>').join('');
    return placeCard(x, open, open ? `<span class="place-stars" aria-label="Rank ${r.rank}">${placeStars(x.id)}</span>` : esc(lockText),
      esc(open || unlocked(x.unlock) ? x.blurb : unlockHint(x.unlock)), drops, open ? `${fmtN(r.n)} trips here · ${x.xp} XP a trip` : '', 'area');
  }).join('');
  return `<div class="card where"><div><h2>Where to?</h2><p class="sub" data-stam-line>${staminaLine()}</p></div></div>
    <div class="areas">${cards}</div>`;
}
// a place on the list: tap it to go there
function placeCard(x, open, chip, blurb, drops, meta, act) {
  const L = x.look || {}, art = placeArt(x.id);
  return `<button class="area place-card${open ? '' : ' locked'}${art ? ' has-art' : ''}" style="--a:${L.a || 'var(--accent)'};--b:${L.b || 'var(--water)'}${art ? `;--art:${art}` : ''}" ${open ? `data-act="${act}" data-id="${x.id}"` : 'disabled'}>
    <span class="area-top"><b>${esc(x.n)}</b><span class="chip plain">${chip}</span></span>
    <span class="sub">${blurb}</span><span class="drops">${drops}</span>${meta ? `<span class="place-meta">${meta}</span>` : ''}${open ? '<span class="place-go" aria-hidden="true">›</span>' : ''}</button>`;
}
// the top of a place's page: its colours, a few of its finds, the season's mood
function placeHero(x, back, body) {
  const L = x.look || {}, w = weather(), art = placeArt(x.id);
  const icons = art ? [] : (I.area[x.id] ? Object.keys(x.drops).filter(k => k !== 'none') : x.fish.map(f => f[0])).slice(0, 6);
  const scene = icons.map((k, i) => `<span class="ps ps${i}">${state.seen[k] ? pic(k, 32) : ''}</span>`).join('');
  return `<div class="card trail place-hero${art ? ' has-art' : ''}${back === 'water-back' ? ' water' : ''}" style="--a:${L.a || 'var(--accent)'};--b:${L.b || 'var(--water)'}${art ? `;--art:${art}` : ''}">
    <div class="place-scene" aria-hidden="true">${scene}</div>
    <button class="place-back" data-act="${back}">‹ ${I.area[x.id] ? 'All places' : 'All waters'}</button>
    <div><h2>${esc(x.n)}</h2><p class="place-mood">${esc(placeMood(x.id))}</p>
      <p class="place-line"><span class="place-stars">${placeStars(x.id)}</span> ${esc(C.core.places.titles[placeRank(x.id)])} · ${esc(season())} · ${esc(w.n)}</p></div>
    ${body}</div>`;
}
// what turns up in a place, and how many of each you've found there
function placeFinds(id, list, title) {
  const r = placeRec(id);
  const rows = list.map(([k, w, rar]) => {
    const seen = state.seen[k], rare = rar !== undefined ? rar >= 3 : w < 3;
    const tag = rar !== undefined ? C.core.rarity[rar].n : rare ? 'rare' : 'common';
    return `<button class="find${seen ? '' : ' unknown-find'}" ${seen ? `data-act="item" data-id="${k}"` : 'disabled'}>${seen ? pic(k, 28) : '<span class="unknown">?</span>'}
      <span><b>${seen ? esc(itemName(k)) : 'Not found yet'}</b><small class="${rare ? 'rare-tag' : ''}">${esc(tag)}${seen ? ` · ${fmtN(r.got[k] || 0)} here` : ''}</small></span></button>`;
  }).join('');
  return `<div class="card"><div class="label">${esc(title)}</div><div class="finds">${rows}</div></div>`;
}
// the place's rank: how far along, and what the next one brings
function placeRankCard(id) {
  const P = C.core.places, r = placeRec(id), steps = placeSteps(id), next = steps[r.rank], area = placeIsArea(id);
  const what = area ? 'trips' : 'catches', rare = area ? 'rare finds' : 'rare fish';
  return `<div class="card place-rank"><div class="row between"><h2>Getting to know ${esc(placeName(id))}</h2><span class="place-stars">${placeStars(id)}</span></div>
    <p class="sub">${esc(P.titles[r.rank])} · ${fmtN(r.n)} ${what} here${r.rank ? ` · ${rare} +${r.rank * P.luck}% here` : ''}</p>
    ${next ? `${progressBar(r.n, next)}<p class="sub num">${fmtN(r.n)}/${fmtN(next)} ${what} to ${esc(P.titles[r.rank + 1])}: ${rare} +${(r.rank + 1) * P.luck}% here, and ${fmtC(placeCoins(r.rank + 1))}</p>` : `<p class="sub">You know every corner of it.</p>`}</div>`;
}
function viewPlace(a) {
  const s = staminaLeft();
  const mine = exploreLog.filter(l => l.at === a.id).slice(0, 6);
  const log = mine.length ? mine.map(l => `<div class="log-line">${l.html}<span class="t">${esc(l.when)}</span></div>`).join('') : '<p class="muted">Each trip costs 1 stamina. Sometimes something unexpected happens.</p>';
  const drops = Object.entries(a.drops).filter(([k]) => k !== 'none').sort((x, y) => y[1] - x[1]);
  return placeHero(a, 'place-back', `<p class="sub" data-stam-line>${staminaLine()}</p>
      <div class="trail-btns"><button class="btn" data-act="explore" data-n="1" data-need="1" ${s >= 1 ? '' : 'disabled'}>Explore</button>
      ${tripButtons('explore', s)}</div>`)
    + trailDrinkBar()
    + `<div class="card"><div class="label">Trail log</div><div class="log">${log}</div></div>`
    + placeFinds(a.id, drops, 'Found here') + placeRankCard(a.id);
}
/* Several trips at once is the Long Trips perk: each level adds a bigger button (×3, ×10, ×25, then All); none before it */
function tripButtons(act, s) {
  const p = (C.core.perks || []).find(x => x.id === 'trips'), r = perkRank('trips'), counts = (p && p.counts) || [];
  const label = n => (n === 0 ? 'All' : `×${n}`);
  const btn = n => `<button class="btn ghost" data-act="${act}" data-n="${n === 0 ? 'all' : n}" data-need="1" ${s >= 1 ? '' : 'disabled'}>${label(n)}</button>`;
  return counts.slice(0, r).slice(-2).map(btn).join('');   // nothing shows until the perk is learned
}
function viewMine() {
  const m = state.mine, k = C.core.mine;
  const need = mineGate(m.floor + 1);
  const depth = m.floor > k.floors ? `<span class="chip plain gold">The Deep · ${m.floor - k.floors} below the vault</span>` : Array.from({ length: k.floors }, (_, i) => `<i class="${i < m.floor ? 'on' : ''} ${k.checkpoints.includes(i + 1) ? 'cp' : ''}"></i>`).join('');
  const band = mineBand(m.floor);
  const drops = Object.keys(band.drops).filter(x => x !== 'none').concat(m.floor >= 25 ? ['starshard'] : []).map(x => state.seen[x] ? pic(x, 24) : '<span class="unknown">?</span>').join('');
  const s = staminaLeft();
  const down = m.floor >= mineMax() ? '<span class="chip plain">The bottom</span>'
    : m.stairs ? `<button class="btn sun" data-act="descend" ${lvl('mining') >= need ? '' : 'disabled'}>Go down to floor ${m.floor + 1}${need && lvl('mining') < need ? ` (Mining ${need})` : ''}</button>`
    : '<span class="sub">Keep digging to find the way down.</span>';
  const lifts = mineCheckpoints().filter(f => f <= m.deepest && f !== m.floor).map(f => `<button class="btn small ghost" data-act="lift" data-n="${f}">Floor ${f}</button>`).join('');
  const log = mineLog.length ? mineLog.map(l => `<div class="log-line">${l.html}<span class="t">${esc(l.when)}</span></div>`).join('') : '<p class="muted">Nothing yet. Dig!</p>';
  return `<div class="card trail mine${k.art ? ' has-art' : ''}"${k.art ? ` style="--art:url(${k.art})"` : ''}><div class="row between"><h2>Floor ${m.floor}</h2><span class="sub">Deepest: ${m.deepest}</span></div>
      <div class="depth" aria-label="Floor ${m.floor} of ${k.floors}">${depth}</div>
      <p class="sub" data-stam-line>${staminaLine()}</p>
      <div class="trail-btns"><button class="btn" data-act="dig" data-n="1" data-need="1" ${s >= 1 ? '' : 'disabled'}>Dig</button>
      ${tripButtons('dig', s)}</div>
      <div class="row">${down}</div></div>
    <div class="card"><div class="row between"><div class="label">Found on this level</div><span class="drops">${drops}</span></div><div class="log">${log}</div></div>
    ${lifts ? `<div class="card"><h2>The old lift</h2><p class="sub">Ride down to any landing you've reached.</p><div class="row">${lifts}</div></div>` : ''}`;
}
function viewAdventures() {
  const open = I.advs.filter(a => !state.advDone[a.id] && reqMet(a.req));
  const done = I.advs.filter(a => state.advDone[a.id]);
  const later = I.advs.length - open.length - done.length;
  const card = (a, isDone) => `<div class="card adv${isDone ? ' done' : ''}"><div><b>${esc(a.n)}</b><p class="sub">${esc(placeName(a.where))}</p></div>
    ${isDone ? '<span class="chip plain">Done</span>' : `<button class="btn small" data-act="adventure" data-id="${a.id}">Set out</button>`}
    <p class="sub" style="grid-column:1/-1">${esc(fill(a.blurb))}</p></div>`;
  return `${open.length ? open.map(a => card(a, false)).join('') : '<div class="card"><p class="muted">No adventures right now. Keep following the story and making friends.</p></div>'}
    ${later > 0 ? `<p class="sub">${plural(later, 'more adventure')} will turn up as the valley wakes.</p>` : ''}
    ${done.length ? `<div class="label">Finished</div>${done.map(a => card(a, true)).join('')}` : ''}`;
}
function placeName(w) {
  if (I.area[w]) return I.area[w].n;
  if (I.spot[w]) return I.spot[w].n;
  return { mine: 'The Mine', town: 'Bramblebrook', farm: 'Your farm' }[w] || w;
}

/* ---- Fishing ---- */
function viewFish() {
  const at = waterOpenId();
  if (at) return viewWater(I.spot[at]);
  if (!spotOpen(I.spot[state.spot])) state.spot = 'pond';
  const cards = I.spots.map(sp => {
    const open = spotOpen(sp), r = placeRec(sp.id), n = netState(sp.id);
    const fish = sp.fish.map(([id]) => state.seen[id] ? `<span title="${esc(itemName(id))}">${pic(id, 24)}</span>` : '<span class="unknown">?</span>').join('');
    const net = open && n ? ` · net ${n.caught}/${C.core.nets.cap}` : '';
    return placeCard(sp, open, open ? `<span class="place-stars" aria-label="Rank ${r.rank}">${placeStars(sp.id)}</span>` : unlocked(sp.unlock) ? `Fishing Lv ${sp.lvl}` : 'Story',
      esc(open ? placeMood(sp.id) : unlocked(sp.unlock) ? `Opens at Fishing level ${sp.lvl}` : unlockHint(sp.unlock)), fish, open ? `${fmtN(r.n)} catches here${net}` : '', 'spot');
  }).join('');
  return `<div class="view-head"><h1>Fishing</h1>${weather().id === 'foggy' ? '<p>🌫️ Rare fish are biting</p>' : ''}</div>
    <div class="areas spot-list">${cards}</div>${viewNets()}`;
}
function viewWater(sp) {
  const mine = catchLog.filter(l => l.at === sp.id).slice(0, 6);
  const logHTML = mine.length ? mine.map(l => `<div class="log-line">${l.html}<span class="t">${esc(l.when)}</span></div>`).join('') : '<p class="muted">Cast, and when the bobber dips, hold to reel. Let go when the fish runs.</p>';
  const bait = (id, label, note) => `<button class="bait" data-act="bait" data-id="${id}" aria-pressed="${state.bait === id}">${pic(id, 28)}<span><b>${label}</b><small data-bait="${id}">${have(id)} · ${note}</small></span></button>`;
  const fish = sp.fish.slice().sort((x, y) => y[1] - x[1]);
  const pond = `<div class="pond" id="pond" data-phase="idle">
      <div class="bobber" aria-hidden="true"></div>
      <div class="fish-status" id="fish-status">Pick your bait and cast.</div>
      <div class="fight" id="fight" data-on="" aria-hidden="true"><div class="fight-way"><span class="fw-you">🎣</span><i class="fw-line"></i><span class="fw-fish" id="fw-fish"></span></div><div class="fight-line" aria-label="Line tension"><i></i></div></div>
    </div>`;
  const art = placeArt(sp.id);
  // with a picture, the fishing happens on it: the bobber floats on the picture's own water
  const scene = art ? `<div class="card fish-scene" style="--art:${art}">
      <button class="place-back" data-act="water-back">‹ All waters</button>
      <div class="fish-head"><h2>${esc(sp.n)}</h2><p class="place-mood">${esc(placeMood(sp.id))}</p>
        <p class="place-line"><span class="place-stars">${placeStars(sp.id)}</span> ${esc(C.core.places.titles[placeRank(sp.id)])} · ${esc(season())} · ${esc(weather().n)}</p></div>
      ${pond}<button class="btn big" id="cast-btn" data-act="fish-btn">Cast line</button></div>` : placeHero(sp, 'water-back', '') + pond;
  return `<div class="view-head"><h1>Fishing</h1>${weather().id === 'foggy' ? '<p>🌫️ Rare fish are biting</p>' : ''}</div>
    ${scene}
    <div class="bait-row">${bait('worm', 'Worms', 'basic')}${bait('lure', 'Lures', 'easier fight')}${bait('glowbait', 'Glow grubs', 'legends')}</div>
    ${art ? '' : '<button class="btn big" id="cast-btn" data-act="fish-btn">Cast line</button>'}
    ${fishPerks()}
    <div class="card"><div class="label">Caught here</div><div class="log">${logHTML}</div></div>
    ${castNetBar()}${netsOpen() ? `<div class="card"><h2>Your net here</h2>${netRow(sp)}</div>` : ''}
    ${placeFinds(sp.id, fish, 'In these waters')}${placeRankCard(sp.id)}`;
}
/* The fishing perks, at the water (Max: "not seeing the new fish perks"): what each does next, its rank, and Learn
   right here when you have a point to spend. */
function fishPerks() {
  const free = perkPointsFree();
  const rows = ['creel', 'steady', 'luckyhook'].map(id => {
    const p = (C.core.perks || []).find(x => x.id === id); if (!p) return '';
    const r = perkRank(id), maxed = r >= p.max;
    return `<div class="fp-row"><div class="what"><b>${esc(p.n)} <span class="fp-dots">${'●'.repeat(r)}${'○'.repeat(p.max - r)}</span></b><small>${esc(perkText(p, maxed ? r : r + 1))}</small></div>
      ${maxed ? '<span class="chip plain">Max</span>' : free ? `<button class="btn small" data-act="perk" data-id="${id}">Learn</button>` : ''}</div>`;
  }).join('');
  return `<div class="card fish-perks"><div class="row between"><div class="label">Fishing perks</div>${free ? `<span class="chip plain gold">${free} point${free === 1 ? '' : 's'} to spend</span>` : `<button class="linkish" data-act="go" data-tab="bag" data-sub="perks">Next point ›</button>`}</div>${rows}</div>`;
}
function updateBaitCounts() {
  const notes = { worm: 'basic', lure: 'easier fight', glowbait: 'legends' };
  for (const b of BAITS) { const el = $(`[data-bait="${b}"]`); if (el) el.textContent = `${have(b)} · ${notes[b]}`; }
}
function syncFishDom() {
  const pond = $('#pond'), btn = $('#cast-btn'), st = $('#fish-status'), fightEl = $('#fight');
  if (!pond) return;
  pond.dataset.phase = fishing.phase;
  btn.textContent = { idle: 'Cast line', waiting: 'Wait for a bite…', bite: 'Hold to reel', result: 'Cast again' }[fishing.phase];
  if (fishing.msg) st.innerHTML = fishing.msg;
  if (fightEl) { const on = fishing.phase === 'bite'; fightEl.dataset.on = on ? '1' : ''; fightEl.setAttribute('aria-hidden', on ? 'false' : 'true'); }
}

/* ---- Make ---- */
function viewMake() {
  const s = sub('make');
  const titles = { favs: ['Favorites', 'The things you come back to'], workshop: ['Workshop', 'Turn raw goods into things worth more'], kitchen: ["Gran's kitchen", 'Meals restore stamina or give a boost'], bench: ['Workbench', 'Crafts while you are away'], cellar: ['Cellar', 'Patience pays: age goods into vintages'] };
  const head = `<div class="view-head"><h1>${titles[s][0]}</h1></div>${subtabs('make', { bench: benchReady() > 0, cellar: casksReady() > 0 })}`;
  if (s === 'favs') return head + viewFavs();
  if (s === 'bench') return head + viewBench();
  if (s === 'cellar') return head + viewCellar();
  if (s === 'kitchen') return head + (unlocked('kitchen') ? recipeList(I.meals, mealOpen, 'cook', 'cooking') : lockedCard("Gran's kitchen", 'kitchen'));
  return head + recipeList(I.recipes, recipeOpen, 'craft', 'crafting');
}
function recipeList(list, isOpen, act, skill, all) {
  const open = list.filter(isOpen);
  const next = list.filter(r => !isOpen(r)).slice(0, all ? 99 : 2);
  const card = (r, locked) => {
    const it = I.items[r.id], m = locked ? 0 : maxMake(r), batch = Math.min(m, perkCount('batchmake'));
    const needs = Object.entries(r.need).map(([id, q]) => needChip(id, q, 'rec:' + r.id)).join('');
    const ml = I.meal[r.id];
    const effect = ml && ml.use ? ml.use : r.use ? r.use : ml ? [ml.stamina ? `+${ml.stamina} stamina` : '', ml.buff ? `${I.buffs[ml.buff].n} ${ml.mins}m` : ''].filter(Boolean).join(' · ') : r.upgrade ? 'Farm improvement' : '';
    const lockWhy = !unlocked(r.unlock) ? unlockHint(r.unlock) : `${skillName(skill)} Lv ${r.lvl}`;
    return `<div class="card recipe${locked ? ' locked' : ''}" data-for="rec:${r.id}">${favStar(r.id)}<span class="big-ico">${pic(r.id, 40)}</span>
      <div class="recipe-name"><b>${(r.out || 1) > 1 ? r.out + '× ' : ''}${esc(it.n)}</b><span class="muted num" style="font-size:13px">${locked ? esc(lockWhy) : `sells ${priceOf(r.id)}c${effect ? ' · ' + esc(effect) : ''}`}</span></div>
      <div class="needs">${needs}</div>
      ${locked ? '' : `<div class="row"><button class="btn small" data-act="${act}" data-id="${r.id}" data-n="1" ${m ? '' : 'disabled'}>${act === 'cook' ? 'Cook' : 'Craft'}</button>
        ${perkRank('batchmake') ? `<button class="btn small ghost" data-act="${act}" data-id="${r.id}" data-n="max" ${batch > 1 ? '' : 'disabled'}>Make ${batch > 1 ? batch : perkCount('batchmake') === Infinity ? 'max' : perkCount('batchmake')}</button>` : ''}
        ${act === 'cook' && edible(r.id) && have(r.id) ? `<button class="btn small sun" data-act="eat" data-id="${r.id}">${isDrink(r.id) ? 'Drink one' : 'Eat one'}</button>` : ''}
        ${r.catch && have(r.id) ? `<button class="btn small sun" data-act="use-net" data-id="${r.id}">Cast one</button>` : ''}
        <span class="muted num" style="font-size:13px">You have ${have(r.id)}</span></div>`}</div>`;
  };
  return `<div class="recipes">${open.map(r => card(r, false)).join('')}${next.map(r => card(r, true)).join('')}</div>`;
}

/* Favorites (the Keepsake Shelf perk): recipes you starred, ready to make, then anything else you starred, a tap from its card */
const favList = () => (state.favs || []).filter(id => I.items[id] && (state.seen[id] || I.recipe[id] || I.meal[id]));
const isFav = id => (state.favs || []).includes(id);
const favStar = id => (perkRank('favs') ? `<button class="fav-star${isFav(id) ? ' on' : ''}" data-act="fav" data-id="${id}" aria-pressed="${isFav(id)}" aria-label="${isFav(id) ? 'Take it off your favorites' : 'Add it to your favorites'}">${isFav(id) ? '★' : '☆'}</button>` : '');
function favToggle(id) {
  if (!perkRank('favs') || !I.items[id]) return false;
  const f = state.favs || (state.favs = []);
  const i = f.indexOf(id);
  if (i >= 0) f.splice(i, 1); else if (f.length < 60) f.push(id); else { toast('Your shelf is full. Take something off first.'); return false; }
  return true;
}
function viewFavs() {
  const ids = favList();
  if (!ids.length) return '<div class="card fav-empty"><span class="emo" style="--s:40px">☆</span><p class="sub">Tap ☆ on a recipe or an item to keep it here.</p></div>';
  const set = new Set(ids);
  const crafts = I.recipes.filter(r => set.has(r.id)), meals = unlocked('kitchen') ? I.meals.filter(r => set.has(r.id)) : [];
  const made = new Set(crafts.concat(meals).map(r => r.id)), rest = ids.filter(id => !made.has(id));
  return (crafts.length ? recipeList(crafts, recipeOpen, 'craft', 'crafting', true) : '')
    + (meals.length ? recipeList(meals, mealOpen, 'cook', 'cooking', true) : '')
    + (rest.length ? `<div class="inv fav-inv">${rest.map(id => `<button class="slot" data-act="item" data-id="${id}">${pic(id, 32)}<span class="nm">${esc(itemName(id))}</span><span class="q">${fmtN(have(id))}</span></button>`).join('')}</div>` : '');
}

/* ---- Town ---- */
function viewTown() {
  const s = sub('town');
  ensureChores();
  const unread = state.mail.filter(m => !m.read).length;
  const choresReady = state.chores.list.some(c => !c.claimed && choreProgress(c) >= c.n) || (featureOn('daily') && loginReady()) || (featureOn('festival') && festivalOpenCount() > 0);
  const people = I.vils.some(v => vilAvailable(v) && (canDeliver(v.id) || heartSceneReady(v.id)));
  const TITLES = { army: ['Your army', 'Lands past the hedges'], war: ['Village war', 'Village against village'], warshop: ['War shop', 'Spend your War Spoils'], yard: ['Training yard', 'Fights and hunts'],
    boss: ['Village boss', 'Fight it with your neighbours'], inn: ['The inn', 'Quests and delves'], board: ['Chores', 'Today\'s chores and gifts'], mail: ['Mail', 'Letters from the valley'] };
  const [h1, h2] = curNav() === 'village' ? ['Village', 'Your neighbours and the townsfolk'] : TITLES[s] || ['Bramblebrook', 'The village down the lane'];
  const head = `<div class="view-head"><h1>${esc(h1)}</h1></div>${subtabs('town', { mail: unread > 0, board: choresReady, people, inn: innNew() > 0 })}`;
  if (s === 'village') return head + viewVillage();
  if (s === 'army') return head + viewArmy();
  if (s === 'war') return head + viewWar();
  if (s === 'warshop') return head + (!socialOn() ? signInCard('🍎', 'War shop', ['🏆 Spend War Spoils', '🍎 Blood Apples', '🛡️ Battle gear']) : wv.data ? warShopHTML() : (loadWar(), '<div class="card"><p class="sub">Opening the war shop…</p></div>'));
  if (s === 'yard') return head + viewYard();
  if (s === 'boss') {   // a boss up (or just beaten, until you've seen the card): straight to the fight, no page in between (Max)
    const r = vil.raid && vil.raid.raid;
    if (raidUI.open || (r && (r.status === 'active' || raidUI.doneSeen !== r.id))) {
      const h = raidPageHTML();
      if (h) { if (!raidUI.open) { raidUI.open = true; raidUI.from = 'battle'; } return `<div class="scene raid raid-page" id="raid-page" aria-label="Village boss">${h}</div>`; }
    }
    raidUI.open = false;
  }
  if (s === 'boss') return head + viewBossPage();
  if (s === 'hands') return head + viewHands();
  if (s === 'inn') return head + viewInn();
  if (s === 'shops') return head + viewShops();
  if (s === 'board') return head + viewBoard();
  if (s === 'mail') return head + viewMail();
  return head + viewPeople();
}
function viewPeople() {
  const st = storyStatus();
  const cards = I.vils.filter(vilAvailable).map(v => {
    const step = (st.kind === 'talk' || st.kind === 'deliver') && st.who === v.id;
    const q = curRequest(v.id);
    const h = hearts(v.id), max = C.core.friendship.maxHearts;
    const scene = heartSceneReady(v.id);
    let reqHTML;
    if (!q) reqHTML = `<p class="quote muted">"${esc(fill(pickLineFor(v.id)))}"</p>`;
    else if (!reqMet(q.req)) reqHTML = `<p class="sub">No request right now. Check back ${esc(reqProblems(q.req).join(', '))}.</p>`;
    else reqHTML = `<p class="quote">"${esc(fill(q.say))}"</p>
      <div class="needs">${Object.entries(q.want).map(([id, n]) => needChip(id, n, 'vil:' + v.id)).join('')}</div>
      <p class="reward">Reward: ${esc(giveSummary(q.give))} · +friendship</p>
      <div><button class="btn small" data-act="deliver" data-id="${v.id}" ${canDeliver(v.id) ? '' : 'disabled'}>Give items</button></div>`;
    return `<div class="card npc" data-for="vil:${v.id}">${folk(v.id, 48)}
      <div class="npc-body"><div class="npc-head"><b>${esc(v.n)}</b><span class="hearts" aria-label="${h} of ${max} hearts">${'♥'.repeat(h)}${'♡'.repeat(max - h)}</span></div>
      <p class="sub">${esc(v.role)}</p>
      ${step ? `<button class="story" data-act="story"><span class="label">Main story</span><p>${esc(st.text)}</p><span class="go">${esc(st.btn)}</span></button>` : ''}
      ${reqHTML}
      <div class="row">
        <button class="btn small ghost" data-act="chat" data-id="${v.id}">Chat</button>
        <button class="btn small ghost" data-act="gift" data-id="${v.id}" ${state.gifted[v.id] === dayKey() ? 'disabled' : ''}>${state.gifted[v.id] === dayKey() ? 'Gift given today' : 'Give a gift'}</button>
        ${scene ? `<button class="btn small sun" data-act="heart" data-id="${v.id}">♥ ${esc(scene.title)}</button>` : ''}
      </div></div></div>`;
  }).join('');
  return cards;
}
const pickLineFor = vid => pickLine((I.vil[vid] || {}).greet) || 'Lovely day, isn\'t it?';
function giveSummary(g) {
  if (!g) return '';
  const bits = [];
  if (g.coins) bits.push(`${fmtN(g.coins)} coins`);
  for (const [sk, x] of Object.entries(g.xp || {})) bits.push(`${x} ${skillName(sk)} XP`);
  for (const [id, n] of Object.entries(g.items || {})) bits.push(`${n}× ${itemName(id)}`);
  if (g.plots) bits.push('a new farm plot');
  return bits.join(' · ');
}
function viewShops() {
  const nextBarn = C.core.barn[state.barn + 1];
  const pc = plotCost();
  const rows = C.core.store.filter(s => unlocked(s.unlock)).map(s => `<div class="store-item">${pic(s.item, 32)}<div class="what"><b>${esc(itemName(s.item))} ×${s.qty}</b><small>You have ${have(s.item)}</small></div>
    <button class="btn small" data-act="buy" data-id="${s.id}" ${state.coins >= storePrice(s) ? '' : 'disabled'}>${fmtN(storePrice(s))}c</button></div>`).join('');
  let saffi = '';
  if (unlocked('merchant')) {
    ensureMerchant();
    const m = state.merchant;
    const left = 10 - (m.sold || 0);
    saffi = `<div class="card"><div class="row" style="gap:12px">${folk('saffi', 48)}<div><h2>Saffi's painted cart</h2><p class="sub">"${esc(fill(pickLine(I.merchant.greet) || 'Rare things, fair prices!'))}"</p></div></div>
      ${m.stock.map((s, i) => `<div class="store-item">${pic(s.item, 32)}<div class="what"><b>${esc(itemName(s.item))} ×${s.qty}</b><small>${s.sold ? 'Sold' : 'Today only'}</small></div>
        <button class="btn small" data-act="saffi-buy" data-i="${i}" ${!s.sold && state.coins >= s.price ? '' : 'disabled'}>${fmtN(s.price)}c</button></div>`).join('')}
      <div class="store-item">${pic(m.want, 32)}<div class="what"><b>Saffi wants ${esc(itemName(m.want))}</b><small>Pays double: ${fmtN(priceOf(m.want) * 2)}c each, up to ${left} more today</small></div>
        <button class="btn small sun" data-act="saffi-sell" ${have(m.want) && left > 0 ? '' : 'disabled'}>Sell ${Math.min(have(m.want), left) || ''}</button></div></div>`;
  }
  return `<div class="card" data-tour="store"><h2>Pennywhistle's General Store</h2>
    ${rows}
    <div class="store-item"><span class="emo" style="--s:32px">🟩</span><div class="what"><b>New farm plot</b><small>${state.plots.length}/${C.core.plots.max} plots</small></div>
      ${state.plots.length < C.core.plots.max ? `<button class="btn small" data-act="buy-plot" ${state.coins >= pc ? '' : 'disabled'}>${fmtC(pc)}</button>` : '<span class="chip plain">All bought</span>'}</div>
    ${C.core.bed ? (() => { const b = bedNext(), cur = C.core.bed.levels[state.bed || 0]; return `<div class="store-item"><span class="emo" style="--s:32px">🛏️</span><div class="what"><b>${b ? `${state.bed ? 'Upgrade to' : 'Buy'} a ${esc(b.n.toLowerCase())}` : esc(cur.n)}</b><small>${state.bed ? `Saves up to ${fmtN(bankCap())} stamina while yours is full` : 'Saves the stamina a full bar would waste'}${b ? ` → ${fmtN(b.mult * maxStamina())}` : ''}</small></div>
      ${b ? `<button class="btn small" data-act="bed-buy" ${state.coins >= b.cost ? '' : 'disabled'}>${fmtC(b.cost)}</button>` : '<span class="chip plain">Best</span>'}</div>`; })() : ''}
    <div class="store-item"><span class="emo" style="--s:32px">🛖</span><div class="what"><b>${nextBarn ? `Upgrade to ${esc(nextBarn.n)}` : esc(C.core.barn[state.barn].n)}</b><small>Holds ${fmtN(cap())} of each item${nextBarn ? ` → ${fmtN(nextBarn.cap)}` : ''}</small></div>
      ${nextBarn ? `<button class="btn small" data-act="buy-barn" ${state.coins >= nextBarn.cost ? '' : 'disabled'}>${fmtC(nextBarn.cost)}</button>` : '<span class="chip plain">Maxed</span>'}</div>
  </div>${featureOn('exchange') ? viewExchange() : ''}${saffi}`;
}
function viewBoard() {
  ensureChores();
  const chores = state.chores.list.map((c, i) => {
    const d = C.core.chores.find(x => x.id === c.id), p = choreProgress(c), done = p >= c.n;
    return `<div class="chore${c.claimed ? ' done' : ''}"><div class="what"><b>${esc(d.text.replace('{n}', fmtN(c.n)))}</b>${progressBar(p, c.n)}<small class="muted num">${fmtN(p)}/${fmtN(c.n)} · ${c.coins} coins${d.items ? ' + bait' : ''}</small></div>
      ${c.claimed ? '<span class="chip plain">Claimed</span>' : `<button class="btn small" data-act="chore" data-i="${i}" ${done ? '' : 'disabled'}>Claim</button>`}</div>`;
  }).join('');
  const all = state.chores.list.every(c => c.claimed);
  const w = weather();
  return `${featureOn('daily') ? viewDaily() : ''}${featureOn('festival') ? viewFestival() : ''}<div class="card" data-tour="chores"><div class="row between"><h2>Today's chores</h2><span class="chip plain">New list at midnight</span></div>${chores}
      ${all && !state.chores.bonus ? '<button class="btn sun" data-act="chore-bonus">All done! Claim bonus: 2 Grow Tonic</button>' : ''}</div>
    <div class="card"><h2>Valley almanac</h2><p>Day ${dayNumber()} · ${esc(season())}</p><p class="sub">Weather: ${esc(w.n)}. ${esc(w.desc)}</p>
      <p class="sub">Seasons turn every seven days. Weather changes at midnight.</p></div>`;
}
// what a boss share letter holds, in one line
function shareLine(s) {
  const it = s.items || {}, gear = Object.keys(it).filter(id => I.items[id] && isGear(id));
  return [`${fmtShort(s.c)} coins`, s.xp && myClass() ? `${fmtShort(s.xp)} battle XP` : '', it.boss_rune ? `${it.boss_rune} 🔷` : '', ...gear.map(itemName)].filter(Boolean).join(' · ');
}
function viewMail() {
  if (!state.mail.length) return '<div class="card"><p class="muted">No letters yet. Folks write as they get to know you.</p></div>';
  return state.mail.map(m => {
    if (m.raid) return `<button class="letter${m.read ? '' : ' unread'}" data-act="letter" data-id="${esc(m.id)}"><span class="emo" style="--s:40px" aria-hidden="true">${m.raid.won ? '🏆' : '🐉'}</span><span class="what"><b>Your share: ${esc(m.raid.boss)}</b><small>From your village · ${esc(shareLine(m.raid))}</small></span></button>`;
    const l = I.letters.find(x => x.id === m.id);
    if (!l) return '';
    return `<button class="letter${m.read ? '' : ' unread'}" data-act="letter" data-id="${m.id}">${folk(l.from, 40)}<span class="what"><b>${esc(fill(l.subject))}</b><small>From ${esc(vilName(l.from))}${l.give && !m.claimed ? ' · gift inside' : ''}</small></span></button>`;
  }).join('');
}

/* ---- Bag ---- */
function viewBag() {
  const s = sub('bag');
  const head = `<div class="view-head"><h1>${{ sheet: 'Profile', items: 'Bag', perks: 'Perks', almanac: 'Almanac', bestiary: 'Bestiary', feats: 'Feats', settings: 'Settings' }[s]}</h1><p>${s === 'items' ? `Barn holds ${fmtN(cap())} of each item` : s === 'almanac' ? `${Object.keys(state.seen).length} of ${Object.keys(I.items).length} found` : s === 'feats' ? `${Object.keys(state.ach).length} of ${I.ach.length} earned` : ''}</p></div>${subtabs('bag', { items: overflowCount() > 0, perks: featureOn('bag:perks') && perkPointsFree() > 0, sheet: gearEmptyFillable() > 0 })}`;
  if (s === 'perks') return head + viewPerks();
  if (s === 'almanac') return head + viewAlmanac();
  if (s === 'feats') return head + viewFeats();
  if (s === 'sheet') return head + viewSheet();
  if (s === 'bestiary') return head + viewBestiary();
  if (s === 'settings') return head + viewSettings();
  return head + viewItems();
}
function viewItems() {
  const ids = Object.keys(I.items).filter(id => have(id) > 0);
  const groups = Object.keys(C.core.types).map(t => {
    const list = ids.filter(id => I.items[id].t === t);
    if (!list.length) return '';
    const sellable = ['crop', 'fruit', 'fish', 'forage', 'ore', 'animal'].includes(t);
    return `<div class="card"><div class="row between"><h2>${esc(C.core.types[t])}</h2>${sellable ? `<button class="btn small ghost" data-act="sell-type" data-t="${t}">Sell all</button>` : ''}</div>
      <div class="inv">${list.map(id => slotHTML(id)).join('')}</div></div>`;
  }).join('');
  const lost = overflowCount() ? `<div class="card" style="border-color:var(--sun)"><div class="row between"><h2>Lost &amp; found</h2><button class="btn small sun" data-act="take-overflow">Take what fits</button></div>
    <p class="sub">These didn't fit in your barn, so they're waiting here. Sell something or upgrade the barn, then take them.</p>
    <div class="row">${Object.entries(state.overflow).map(([id, n]) => chip(id, n)).join('')}</div></div>` : '';
  return lost + (groups || '<div class="card"><p class="muted">Your bag is empty. Harvest, explore or fish to fill it.</p></div>');
}
function slotHTML(id, act = 'item') {
  const t = masteryTier(id);
  return `<button class="slot${have(id) >= cap() ? ' full' : ''}${rarClass(id)}" data-act="${act}" data-id="${id}">${t ? `<span class="stars">${'★'.repeat(t)}</span>` : ''}${state.locked[id] ? '<span class="lock" aria-label="Locked">🔒</span>' : ''}${pic(id, 32)}<span class="nm">${esc(itemName(id))}</span><span class="q">${have(id)}</span></button>`;
}
function viewAlmanac() {
  const groups = Object.keys(C.core.types).filter(t => t !== 'key').map(t => {
    const list = Object.keys(I.items).filter(id => I.items[id].t === t);
    const found = list.filter(id => state.seen[id]).length;
    return `<div class="card"><div class="row between"><h2>${esc(C.core.types[t])}</h2><span class="chip plain">${found}/${list.length}</span></div>
      <div class="inv">${list.map(id => state.seen[id] ? `<button class="slot" data-act="item" data-id="${id}">${masteryTier(id) ? `<span class="stars">${'★'.repeat(masteryTier(id))}</span>` : ''}${pic(id, 32)}<span class="nm">${esc(itemName(id))}</span><span class="q">${fmtN(state.got[id] || 0)}</span></button>`
        : '<div class="slot unseen"><span class="unknown">?</span><span class="nm">Not found</span></div>').join('')}</div></div>`;
  }).join('');
  return groups;
}
function viewFeats() {
  const row = a => {
    const got = state.ach[a.id], v = Math.min(statValue(a.stat), achGoal(a));
    return `<div class="feat${got ? ' got' : ''}"><span class="medal">${got ? '★' : ''}</span><div class="what"><b>${esc(a.n)}</b><small>${esc(a.desc)}${got ? '' : a.stat === 'armypower' ? ` · ${fmtShort(might(v))}/${fmtShort(might(achGoal(a)))}` : ` · ${fmtN(v)}/${fmtN(achGoal(a))}`}</small></div><span class="sub">${esc(giveSummary(a.give))}</span></div>`;
  };
  // the valley's feats, then the fighting half's (shown once the army or the inn is open to you)
  const valley = I.ach.filter(a => a.group !== 'battle'), battle = I.ach.filter(a => a.group === 'battle');
  const showBattle = featureOn('town:army') || myClass() || battle.some(a => state.ach[a.id]);
  const head = (t, list) => `<div class="row between"><h2>${t}</h2><span class="chip plain">${list.filter(a => state.ach[a.id]).length}/${list.length}</span></div>`;
  return `<div class="card">${head('The valley', valley)}${valley.map(row).join('')}</div>
    ${showBattle ? `<div class="card">${head('Battle and the army', battle)}${battle.map(row).join('')}</div>` : ''}`;
}
function viewSettings() {
  const s = state.stats;
  const where = cloud.ready ? 'Saved to your Claude account and on this device.' : online ? 'Saved online to your account and on this device.' : 'Saved on this device. Make an account above, or use a save code, to move your farm to another device.';
  return `<div class="card"><h2>${esc(state.name || 'Your farmer')}</h2><div class="stats">
      <div class="stat"><b>${dayNumber()}</b><span>days in the valley</span></div>
      <div class="stat"><b>${fmtN(s.harvested)}</b><span>crops harvested</span></div>
      <div class="stat"><b>${fmtN(s.fish)}</b><span>fish caught</span></div>
      <div class="stat"><b>${fmtN(s.explores)}</b><span>trips explored</span></div>
      <div class="stat"><b>${fmtN(s.digs)}</b><span>digs in the mine</span></div>
      <div class="stat"><b>${fmtN(s.crafted)}</b><span>items crafted</span></div>
      <div class="stat"><b>${fmtN(s.cooked)}</b><span>meals cooked</span></div>
      <div class="stat"><b>${fmtN(s.earned)}</b><span>coins from sales</span></div>
    </div></div>
    ${onlineCard()}
    ${feedbackCardHTML()}
    ${online ? safetyCardHTML() : ''}
    <div class="card"><h2>Sound</h2>
      <div class="toggle"><div class="what"><b>Sound effects</b><small>Soft sounds for harvesting, fishing, coins and story moments</small></div><button class="switch" role="switch" aria-label="Sound effects" aria-checked="${!state.opts.soundOff}" data-act="opt" data-id="soundOff"></button></div>
      ${state.opts.soundOff ? '' : `<label class="label" for="vol">Volume</label><input type="range" class="vol" id="vol" min="0" max="100" value="${Math.round(volume() * 100)}">`}</div>
    <div class="card"><h2>Help &amp; comfort</h2>
      <div class="toggle"><div class="what"><b>Tutorials</b><small>A short guided tour the first time you open each screen</small></div><button class="switch" role="switch" aria-label="Tutorials" aria-checked="${!state.opts.tipsOff}" data-act="opt" data-id="tipsOff"></button></div>
      <div class="toggle"><div class="what"><b>Relaxed fishing</b><small>Fish fight less, the line holds longer, more time to react</small></div><button class="switch" role="switch" aria-label="Relaxed fishing" aria-checked="${!!state.opts.relaxedFish}" data-act="opt" data-id="relaxedFish"></button></div>
      <div class="toggle"><div class="what"><b>Type out story text</b><small>Lines appear letter by letter. Turn off to show each line at once</small></div><button class="switch" role="switch" aria-label="Type out story text" aria-checked="${!state.opts.instantText}" data-act="opt" data-id="instantText"></button></div>
      <div class="row"><button class="btn small ghost" data-act="replay-tours">Show all tutorials again</button></div></div>
    <div class="card"><h2>Save</h2><p class="sub">${where}</p>
      <div class="row"><button class="btn small ghost" data-act="export">Show save code</button><button class="btn small ghost" data-act="import-open">Load a save code</button><button class="btn small danger" data-act="start-over">Start over</button></div>
      <div id="save-box"></div></div>
    <div class="card"><h2>About</h2><p class="sub">Jarldoms. Pixel art from the CraftPix and Nine Realms packs. Everything else made for this game.</p>
      <p class="sub">${legalLink('privacy', 'Privacy policy')} · ${legalLink('terms', 'Terms')} · ${legalLink('support', 'Help')}${typeof BUILD === 'string' && !BUILD.startsWith('/*') ? ` · Version ${esc(BUILD)}` : ''}</p></div>`;
}
