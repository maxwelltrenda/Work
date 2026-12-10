/* ---------- tracking what you're short of ----------
   Something needs 15 Plank and you have 3: tap it and it's tracked. A small badge in the corner (its picture and 3/15)
   follows you on every page; tap it for how to get the rest: the recipe that makes it and what that needs, or where it's
   found, each with a button that goes there. When you have enough it glows, and takes you back to what wanted it.
   It belongs to this screen only (state.track is a UI field, never checked by the server). */
const TRACK_MAX_STEPS = 3;
// ways to get an item, best first, each with where to go
function itemWays(id) {
  const out = [], crop = I.crop[id];
  if (I.recipe[id]) out.push({ i: '🔨', t: 'Make it at the Workshop', go: { tab: 'make', sub: 'workshop' }, rec: I.recipe[id] });
  if (I.meal[id]) out.push({ i: '🍲', t: 'Cook it in the Kitchen', go: { tab: 'make', sub: 'kitchen' }, rec: I.meal[id] });
  if (crop) out.push({ i: '🌱', t: 'Grow it in the Fields', go: { tab: 'farm', sub: 'fields' } });
  if (I.tree[id]) out.push({ i: '🌳', t: 'Pick it in the Orchard', go: { tab: 'farm', sub: 'orchard' } });
  I.animals.forEach(a => { if (a.produce === id) out.push({ i: '🐔', t: `${a.n}, on the farm`, go: { tab: 'farm', sub: 'animals' } }); });
  const areas = I.areas.filter(a => a.drops[id] && areaOpen(a)).sort((a, b) => b.drops[id] / Object.values(b.drops).reduce((x, y) => x + y, 0) - a.drops[id] / Object.values(a.drops).reduce((x, y) => x + y, 0));
  if (areas.length) out.push({ i: '🧭', t: `Explore ${areas[0].n}`, go: { tab: 'wilds', sub: 'explore', area: areas[0].id } });
  else { const shut = I.areas.find(a => a.drops[id]); if (shut) out.push({ i: '🔒', t: `${shut.n} (Foraging ${shut.lvl})`, go: { tab: 'wilds', sub: 'explore' } }); }
  if (C.core.mine.bands.some(b => b.drops[id])) out.push({ i: '⛏️', t: 'Dig in the Mine', go: { tab: 'wilds', sub: 'mine' } });
  const spot = I.spots.find(s => s.fish.some(x => x[0] === id));
  if (spot) out.push({ i: '🎣', t: `Fish at ${spot.n}`, go: { tab: 'fish', sub: '' } });
  if (C.core.store.some(s => s.item === id)) out.push({ i: '🏪', t: 'Buy it at the General store', go: { tab: 'market', sub: 'shops' } });
  return out;
}
// up to two pins at once (Max); a third takes the place of the oldest
const TRACK_MAX = 2;
// what you're tracking, oldest first (state.track was the single pin before there could be two)
function tracks() {
  if (state.track) { state.tracks = [state.track]; delete state.track; }
  if (!Array.isArray(state.tracks)) state.tracks = [];
  state.tracks = state.tracks.filter(T => T && I.items[T.id]).slice(-TRACK_MAX);
  return state.tracks;
}
// l: an army land; f: what wanted it on the page ('vil:<id>', 'rec:<id>', 'story'), so "You have enough" goes back there
function track(id, n, l, f) {
  const L = tracks(), T = { id, n: Math.max(1, +n || 1), l: l === undefined || l === '' ? null : +l, f: f || null, from: { tab: state.tab, sub: state.sub[state.tab] || '' }, at: now() };
  const same = L.findIndex(x => x.id === id);
  let gone = null;
  if (same >= 0) L.splice(same, 1);
  L.push(T);
  if (L.length > TRACK_MAX) gone = L.shift();
  saveLocal();
  toast(`📌 Tracking ${itemName(id)}${gone ? ` (stopped ${itemName(gone.id)})` : ''}`, 'lvl');
}
function trackStop(i) { const L = tracks(); if (L[i]) { L.splice(i, 1); saveLocal(); } }
function trackDone(i = 0) {
  const L = tracks(), T = L[i]; if (!T) return;
  L.splice(i, 1); saveLocal();
  if (T.l != null && armyLands()[T.l]) { goPlace('town', 'army'); setTimeout(() => armySpotSheet(T.l), 60); return; }
  if (T.f === 'story') { openJournal(); return; }
  if (!T.from || !T.from.tab) { toast(`✓ ${fmtN(T.n)} ${itemName(T.id)} ready`); return; }
  goPlace(T.from.tab, T.from.sub);
  // back on the page: bring what wanted it into view and light it up
  if (T.f) setTimeout(() => {
    const e = document.querySelector(`#view [data-for="${T.f}"]`);
    if (!e) return;
    e.scrollIntoView({ block: 'center' });
    e.classList.add('trk-back'); setTimeout(() => e.classList.remove('trk-back'), 1800);
  }, 80);
}
const trackDoneText = T => (T.l != null ? 'go upgrade' : T.f === 'story' ? 'hand them in' : T.f && T.f.startsWith('vil:') ? 'go give them' : T.f && T.f.startsWith('rec:') ? 'go make it' : 'go back');
// how to get the rest of something: the recipe that makes it and what that needs, or where it's found, each with a
// button that goes there. `top` is the line above the name; `done` is what shows instead once you have enough.
function trackBody(T, top, done) {
  const got = have(T.id), enough = got >= T.n;
  const bar = `<span class="xpbar trk-bar"><i style="width:${Math.min(100, Math.round(got / T.n * 100))}%"></i><b>${fmtN(Math.min(got, T.n))} / ${fmtN(T.n)}</b></span>`;
  let steps = '';
  if (!enough || done == null) {
    const ways = itemWays(T.id).slice(0, TRACK_MAX_STEPS), need = Math.max(1, T.n - got);
    steps = ways.map(w => {
      let sub = '';
      if (w.rec) {   // what the recipe takes for the rest, and where its own parts come from
        const runs = Math.ceil(need / (w.rec.out || 1));
        sub = Object.entries(w.rec.need).map(([nid, k]) => {
          const want = k * runs, h = have(nid), short = h < want, w2 = short ? itemWays(nid)[0] : null;
          return `<div class="trk-sub${short ? '' : ' ok'}">${pic(nid, 20)}<span>${esc(itemName(nid))} <b>${fmtN(Math.min(h, want))}/${fmtN(want)}</b></span>${w2 ? `<button class="btn small ghost" data-act="track-go" data-tab="${w2.go.tab}" data-sub="${w2.go.sub}" data-area="${w2.go.area || ''}">${w2.i} ${esc(w2.t)}</button>` : short ? '' : '<span class="trk-ok">✓</span>'}</div>`;
        }).join('');
      }
      return `<div class="trk-way"><button class="gbtn trk-go" data-act="track-go" data-tab="${w.go.tab}" data-sub="${w.go.sub}" data-area="${w.go.area || ''}"><span>${w.i}</span>${esc(w.t)}${w.rec && (w.rec.out || 1) > 1 ? ` (${w.rec.out} each)` : ''}</button>${sub}</div>`;
    }).join('') || '<p class="sub">Comes from rewards: keep playing.</p>';
  }
  return `<div class="trk-card${enough ? ' done' : ''}"><div class="trk-head">${pic(T.id, 34)}<div class="trk-meta"><span class="trk-label">${top}</span><b>${esc(itemName(T.id))}</b>${bar}</div>
      </div>
    ${enough && done != null ? done : (enough ? '<p class="trk-enough">✓ You have enough</p>' : '') + steps}</div>`;
}
// the full card, opened from its badge
function trackCard(i = 0) {
  const T = tracks()[i];
  if (!T) return '';
  return trackBody(T, '📌 Tracking', `<button class="gbtn gold big" data-act="track-done" data-i="${i}">✓ You have enough · ${trackDoneText(T)}</button>`);
}
/* Tapping something a recipe, a villager or the story wants (Max: "Clicking an ingredient should have a pop up to
   tell you how to get it as well"): how to get it, each way with a button that goes there, and Track it to keep it in
   the corner. An army cost opens it too, with a way back to the land. */
function needSheet(id, n, l, f) {
  if (!I.items[id]) return;
  const T = { id, n: Math.max(1, +n || 1), l: l === undefined || l === '' || l === null ? null : +l, f: f || null };
  const i = tracks().findIndex(x => x.id === id), short = have(id) < T.n;
  const trackBtn = i >= 0 ? `<button class="btn small ghost" data-act="track-stop" data-i="${i}">Stop tracking</button>`
    : short ? `<button class="btn small sun" data-act="track" data-id="${id}" data-n="${T.n}" data-l="${T.l == null ? '' : T.l}"${T.f ? ` data-for="${T.f}"` : ''}>📌 Track it</button>` : '';
  const back = T.l != null && armyLands()[T.l] ? `<button class="btn small ghost" data-act="army-spot" data-l="${T.l}">‹ Back</button>` : '';
  openSheet(`<div data-sheet="need"></div>${trackBody(T, i >= 0 ? '📌 Tracking' : 'How to get it')}
    <div class="sheet-btns">${trackBtn}${state.seen[id] ? `<button class="btn small ghost" data-act="item" data-id="${id}">About it</button>` : ''}${back}<button class="btn small ghost" data-act="sheet-close">Close</button></div>`);
}
function trackSheet(i = 0) {
  if (!tracks()[i]) return;
  openSheet(`<div data-sheet="track"></div>${trackCard(i)}<div class="sheet-btns"><button class="btn small ghost" data-act="track-stop" data-i="${i}">Stop tracking</button><button class="btn small ghost" data-act="sheet-close">Close</button></div>`);
}
// the badges in the corner: what you're tracking and how many, one each
function renderTrackPip() {
  let el = document.getElementById('track-pip');
  if (!el) { el = document.createElement('div'); el.id = 'track-pip'; document.body.appendChild(el); }
  const L = state ? tracks() : [];
  el.innerHTML = L.map((T, i) => {
    const got = have(T.id), done = got >= T.n;
    return `<button class="trk-pip${done ? ' done' : ''}" data-act="track-open" data-i="${i}" aria-label="Tracking ${esc(itemName(T.id))}: ${got} of ${T.n}">${pic(T.id, 22)}<b>${done ? '✓' : `${fmtShort(Math.min(got, T.n))}/${fmtShort(T.n)}`}</b></button>`;
  }).join('');
}
// what's missing from a cost, as chips that say how to get it and offer to track it (coins are just shown)
function needChips(c, l) {
  if (!c) return '';
  const chips = [];
  if (c.coins && state.coins < c.coins) chips.push(`<span class="need-chip coins"><span class="coin"></span>${fmtShort(state.coins)}/${fmtShort(c.coins)}</span>`);
  for (const [id, n] of Object.entries(c.items || {})) if (have(id) < n)
    chips.push(`<button class="need-chip" data-act="need" data-id="${id}" data-n="${n}" data-l="${l === undefined ? '' : l}">${pic(id, 20)}${esc(itemName(id))} <b>${fmtN(have(id))}/${fmtN(n)}</b><span class="need-trk">📌</span></button>`);
  return chips.length ? `<div class="need-chips">${chips.join('')}</div>` : '';
}
