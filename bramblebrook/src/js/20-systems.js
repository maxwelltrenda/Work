/* ---------- game systems ---------- */

/* Bad-luck protection: rare finds that the story or requests rely on are guaranteed within this many tries. */
const PITY = { explore: 90, starshard: 70, legendary: 160 };

/* Fields */
function growFactor() {
  let f = C.core.growScale || 1;   // the pacing knob for every crop timer
  const sp = state.upgrades.sprinkler;
  if (sp) f *= 1 - C.core.upgrades.sprinkler.tiers[sp - 1].pct / 100;
  if (buffOn('greenthumb')) f *= 0.75;
  if (weather().id === 'rainy') f *= 0.85;
  f *= 1 - perkVal('greenthumb') / 100;
  f *= 1 - Math.min(60, stairBonus('grow')) / 100;   // the Lantern Stair
  f *= 1 - charmFx('grow') / 100;
  return f;
}
const seedCost = c => Math.max(1, Math.round(c.seed * (1 - perkVal('thrifty') / 100) * (1 - villageFx('discount') / 100)));
function storePrice(s) { return Math.max(1, Math.round(s.price * (1 - villageFx('discount') / 100))); }
function cropOpen(c) { return lvl('farming') >= c.lvl && (!c.flag || state.flags[c.flag]); }
function plant(i, quiet) {
  const p = state.plots[i];
  if (!p || p.crop) return false;
  const c = I.crop[state.seed];
  if (!c || !cropOpen(c)) return false;
  if (state.coins < seedCost(c)) { if (!quiet) toast(`You need ${seedCost(c)} coins for ${itemName(c.id)} seeds.`); return false; }
  state.coins -= seedCost(c);
  const t = now();
  state.plots[i] = { crop: c.id, at: t, ready: t + Math.round(c.grow * 1000 * growFactor()) };
  return true;
}
function harvest(i) {
  const p = state.plots[i];
  if (!p || !p.crop || p.ready > now()) return 0;
  const c = I.crop[p.crop];
  const sc = state.upgrades.scarecrow ? C.core.upgrades.scarecrow.tiers[0].pct / 100 : 0;
  const bonus = rand() < lvl('farming') * 0.02 + sc + perkVal('bumper') / 100 ? 1 : 0;
  const got = addItem(c.id, 1 + bonus);
  if (!got) return -1;
  state.plots[i] = { crop: null, at: 0, ready: 0 };
  addXP('farming', c.xp);
  state.stats.harvested += got;
  return got;
}
function plotState(p) {
  const t = now();
  const total = Math.max(1, p.ready - p.at), left = Math.max(0, p.ready - t);
  const g = Math.min(1, 1 - left / total);
  return { g, left, ready: left <= 0, stage: left <= 0 ? 4 : g < 0.2 ? 1 : g < 0.55 ? 2 : g < 0.85 ? 3 : 4 };
}
/* A Grow Tonic halves what's left to grow on every plot, once per crop (Max spammed them and blasted through
   Farming 8 to 10: four in a row made a four-hour crop take fifteen minutes). A crop that has had one is marked
   (p.tonic) until it's harvested; sowing again starts fresh. */
// the crops a tonic would speed up now: growing, and not had one yet (Max: you can't drink one that would do nothing)
const tonicTargets = () => { const t = now(); return state.plots.filter(p => p.crop && p.ready > t && !p.tonic).length; };
function useTonic() {
  const t = now(); let n = 0, had = 0;
  state.plots.forEach(p => { if (p.crop && p.ready > t) { if (p.tonic) { had++; return; } p.ready = t + (p.ready - t) / 2; p.tonic = 1; n++; } });
  if (!n) { toast(had ? 'Every crop growing has had its tonic. Sow again for the next one.' : 'Nothing is growing right now. Sow something first.'); return false; }
  takeItem('tonic', 1);
  toast(`Grow Tonic sped up ${plural(n, 'plot')}`);
  return true;
}
function installUpgrade(kind) {
  const u = C.core.upgrades[kind];
  const next = u.tiers[state.upgrades[kind]];
  if (!next || !have(next.item)) return false;
  takeItem(next.item, 1);
  state.upgrades[kind]++;
  toast(`${itemName(next.item)} installed: ${u.desc.replace('{pct}', next.pct)}`, 'lvl');
  return true;
}

/* Orchard */
function treeState(slot) {
  const t = I.tree[slot.tree];
  const cycles = Math.floor((now() - slot.at) / (t.grow * 1000));
  const ready = Math.min(2, cycles);
  return { t, ready, next: ready >= 2 ? 0 : (t.grow * 1000 - ((now() - slot.at) % (t.grow * 1000))) / 1000 };
}
function harvestTree(i) {
  const slot = state.orchard[i];
  if (!slot) return 0;
  const { t, ready } = treeState(slot);
  if (!ready) return 0;
  const got = addItem(t.id, ready * t.yield);
  if (!got) return -1;
  const el = now() - slot.at, per = t.grow * 1000;
  slot.at = ready >= 2 ? now() : now() - (el % per);
  addXP('farming', t.xp * ready);
  return got;
}
// each animal in a pen costs more than the last (core.json animals[].grow)
const animalCost = (a, n = animalRec(a.id).n) => Math.round(a.cost * Math.pow(a.grow || 1, n) / 10) * 10;
const orchardSpotCost = () => { const k = C.core.orchardSpot; return Math.round(k.cost * Math.pow(k.grow, state.orchard.length - C.core.orchardSlots)); };
function buyOrchardSpot() {
  if (state.orchard.length >= (C.core.orchardMax || C.core.orchardSlots)) return false;
  const c = orchardSpotCost();
  if (state.coins < c) return false;
  state.coins -= c; state.orchard.push(null);
  toast('More room in the orchard');
  return true;
}
function plantTree(i, id) {
  const t = I.tree[id];
  if (!t || state.orchard[i] || lvl('farming') < t.lvl || state.coins < t.cost) return false;
  state.coins -= t.cost;
  state.orchard[i] = { tree: id, at: now() };
  toast(`Planted a ${t.n.toLowerCase()}`);
  return true;
}

/* Animals */
function animalState(a) {
  const rec = animalRec(a.id);
  if (!rec.n) return { rec, ready: 0, next: 0 };
  const per = a.every * 1000;
  const cycles = Math.min(C.core.animalStore, Math.floor((now() - rec.at) / per));
  return { rec, ready: cycles * rec.n, cycles, next: cycles >= C.core.animalStore ? 0 : (per - ((now() - rec.at) % per)) / 1000 };
}
function collectAnimal(a) {
  const s = animalState(a);
  if (!s.ready) return 0;
  const got = addItem(a.produce, s.ready);
  if (!got) return -1;
  const per = a.every * 1000;
  s.rec.at = s.cycles >= C.core.animalStore ? now() : now() - ((now() - s.rec.at) % per);
  addXP('farming', a.xp * s.cycles);
  state.stats.collected += got;
  return got;
}
function buyAnimal(a) {
  const rec = animalRec(a.id);
  const cost = animalCost(a);
  if (!unlocked(a.unlock) || rec.n >= a.max || state.coins < cost) return false;
  state.coins -= cost;
  if (!rec.n) rec.at = now();
  rec.n++;
  toast(`A new ${a.one.toLowerCase()} joins the farm`);
  return true;
}
/* Petting: each animal once a day, one tap each, for one bonus of what it makes. A full coop is a lot of taps
   on purpose: Animal Whisperer pets a whole pen in one tap (rank 1), then every animal on the farm (rank 2). */
function pettedIdx(id) {
  if (state.petDay === dayKey()) return Array.from({ length: animalRec(id).n || 0 }, (_, i) => i);
  if (!state.petted || state.petted.day !== dayKey()) return [];
  const v = state.petted.ids[id];
  return Array.isArray(v) ? v : v ? Array.from({ length: animalRec(id).n || 0 }, (_, i) => i) : [];   // older saves petted a pen at once
}
const pettedToday = id => pettedIdx(id).length >= (animalRec(id).n || 0);
function petOne(id, i, quiet) {
  const a = I.animal[id], rec = a && animalRec(id);
  i = Math.floor(+i);
  if (!rec || !rec.n || !(i >= 0 && i < rec.n)) return 0;
  const done = pettedIdx(id);
  if (done.includes(i)) return 0;
  if (!state.petted || state.petted.day !== dayKey()) state.petted = { day: dayKey(), ids: {} };
  state.petted.ids[id] = done.concat(i);
  const n = addItem(a.produce, 1);
  state.stats.collected += n;
  if (!quiet) toast(`The ${a.one.toLowerCase()} loved that: +${n} ${itemName(a.produce)}`);
  return n || 1;
}
function petPen(id) { let n = 0; for (let i = 0; i < (animalRec(id).n || 0); i++) n += petOne(id, i, true); return n; }
function petAnimals() {
  let n = 0;
  for (const a of I.animals) n += petPen(a.id, true);
  if (!n) { toast('No animals to pet yet.'); return false; }
  toast(`Your animals loved the attention: +${n} goods`);
  return true;
}

/* Explore */
let exploreLog = [];
function areaOpen(a) { return lvl('foraging') >= a.lvl && unlocked(a.unlock); }
function exploreTable(drops, at) {
  const lucky = (buffOn('lucky') ? 2 : 1) * (1 + perkVal('keeneye') / 100) * (1 + charmFx('luck') / 100) * placeLuck(at), boost = 1 + lvl('foraging') * 0.03, windy = weather().id === 'windy';
  return Object.entries(drops).map(([k, w]) => {
    if (k !== 'none' && w < 3) w *= boost * lucky;
    if (windy && (k === 'feather' || k === 'eaglefeather')) w *= 2;
    return [k, w];
  });
}
// cider: a drink's trips, at its own stamina cost (drawn from the bed first)
function explore(n, cider) {
  syncStamina();
  const a = I.area[state.area];
  if (!a || !areaOpen(a)) return;
  const times = cider ? cider.trips : n === 'all' ? staminaLeft() : Math.min(+n, staminaLeft());
  if (times <= 0) { toast('Out of stamina. It refills over time, or eat a meal.'); return; }
  const found = {}, full = new Set();
  let empty = 0;
  const table = exploreTable(a.drops, a.id);
  const rares = Object.entries(a.drops).filter(([k, w]) => k !== 'none' && w < 3);
  const pk = 'ex:' + a.id;
  for (let k = 0; k < times; k++) {
    let [id] = pickWeighted(table);
    // bad-luck protection: a rare find is guaranteed within PITY trips
    if (rares.length) {
      if (rares.some(([r]) => r === id)) state.pity[pk] = 0;
      else if ((state.pity[pk] = (state.pity[pk] || 0) + 1) >= PITY.explore) { id = pickWeighted(rares)[0]; state.pity[pk] = 0; }
    }
    if (id === 'none') { empty++; continue; }
    if (addItem(id, 1) === 0) { addOrStash(id, 1); full.add(id); }
    found[id] = (found[id] || 0) + 1;
  }
  spendStamina(cider ? cider.cost : times, !!cider);
  addXP('foraging', a.xp * times);
  state.stats.explores += times;
  notePlace(a.id, times, found);
  const parts = Object.entries(found).map(([id, q]) => chip(id, q > 1 ? q + '×' : null));
  let html;
  if (times === 1 && !parts.length) html = `<span>${esc(a.empty[Math.floor(Math.random() * a.empty.length)])}</span>`;
  else html = `${parts.join('') || '<span>Nothing this time.</span>'}${empty && times > 1 ? `<span class="muted">${empty} empty</span>` : ''}`;
  exploreLog.unshift({ html, at: a.id, when: times > 1 ? `${times} trips` : '1 trip' });
  exploreLog = exploreLog.slice(0, 20);
  if (full.size) toast(`Barn is full of ${[...full].map(itemName).join(', ')}. The extra went to Lost & found in your Bag.`);
  const rare = Object.keys(found).filter(id => (a.drops[id] || 99) < 3);
  if (rare.length) toast(`Rare find: ${rare.map(itemName).join(', ')}!`, 'lvl');
  maybeEncounter(a.id, times);
}
/* Encounters: the scenes that interrupt exploring (and digging). Max found them too many twice over, so now: at most
   one every 20 minutes, a press of Explore brings one at most 15% of the time, and one you've met before comes back
   only one time in five, with a Skip button. The gap is kept in the farm (encLast), so the server rolls the same. */
const ENC_GAP = 20 * 60000;
function maybeEncounter(where, tries) {
  if (now() - (state.encLast || 0) < ENC_GAP) return;
  const chance = 1 - Math.pow(1 - 0.015 * (1 + charmFx('encounter') / 100), tries);
  if (rand() > Math.min(0.15, chance)) return;
  const pool = I.encs.filter(e => e.where.includes(where) && reqMet(e.req) && !(e.once && state.encDone[e.id]));
  if (!pool.length) return;
  const [e] = pickWeighted(pool.map(x => [x, x.weight]));
  // one you've met before only comes back one time in five (Max: they get old fast), and it can be skipped when it does
  const met = !!(state.encSeen || {})[e.id];
  if (met && rand() < 0.8) return;
  (state.encSeen = state.encSeen || {})[e.id] = now();
  state.encLast = now();
  setTimeout(() => { encRepeat = met; playAdventure(e, true); }, 350);
}

/* Mine */
let mineLog = [];
function mineBand(floor) { const b = C.core.mine.bands; return b.find(x => floor >= x.from && floor <= x.to) || (floor > b[b.length - 1].to ? b[b.length - 1] : b[0]); }
const mineMax = () => (C.core.mine.endless ? 999 : C.core.mine.floors);
function mineCheckpoints() { const out = C.core.mine.checkpoints.slice(); for (let f = 30; f <= state.mine.deepest; f += 10) if (!out.includes(f)) out.push(f); return out; }
function mineGate(floor) { return C.core.mine.gates[floor] || 0; }
// past floor 30 the way down gets harder to find the deeper you go: twice as long by floor 180, about seven times at
// the very bottom, so floor 999 is a goal for months rather than weeks (the finds keep getting richer meanwhile)
const mineDepthDrag = floor => (floor > 30 ? 1 + (floor - 30) / 150 : 1);
// and the rare finds (gems, Star Shards) grow richer: twice as likely by floor 130, at most four times from floor 330
const mineDepthLuck = floor => (floor > 30 ? 1 + Math.min(3, (floor - 30) / 100) : 1);
function dig(n) {
  if (!unlocked('mine')) return;
  syncStamina();
  const times = n === 'all' ? staminaLeft() : Math.min(+n, staminaLeft());
  if (times <= 0) { toast('Out of stamina. Rest, or eat something from the kitchen.'); return; }
  const m = state.mine, band = mineBand(m.floor);
  const lucky = (buffOn('lucky') ? 2 : 1) * (1 + perkVal('keeneye') / 100) * (1 + charmFx('luck') / 100) * mineDepthLuck(m.floor);
  const table = Object.entries(band.drops).map(([k, w]) => [k, k !== 'none' && w < 3 ? w * lucky : w]);
  for (const r of C.core.mine.rare) if (m.floor >= r.from) table.push([r.item, r.w * lucky]);
  const found = {}, full = new Set();
  let stairsAt = 0;
  for (let k = 0; k < times; k++) {
    if (!m.stairs && m.floor < mineMax()) {
      const p = Math.max(0.04, C.core.mine.stairs + lvl('mining') * 0.004 + (buffOn('miner') ? 0.08 : 0) + perkVal('prospector') / 100 + charmFx('stairs') / 100 - (m.floor > 30 ? Math.min(0.06, (m.floor - 30) * 0.002) : 0)) / mineDepthDrag(m.floor);
      if (rand() < p) { m.stairs = true; stairsAt = k + 1; }
    }
    let [id] = pickWeighted(table);
    if (m.floor >= 25) {
      if (id === 'starshard') state.pity['mine:star'] = 0;
      else if ((state.pity['mine:star'] = (state.pity['mine:star'] || 0) + 1) >= PITY.starshard) { id = 'starshard'; state.pity['mine:star'] = 0; }
    }
    if (id === 'none') continue;
    if (addItem(id, 1) === 0) { addOrStash(id, 1); full.add(id); }
    found[id] = (found[id] || 0) + 1;
  }
  spendStamina(times);
  addXP('mining', times * (2 + Math.min(m.floor, 30) * 0.25));   // past floor 30 digging pays no more than at 30
  state.stats.digs += times;
  const parts = Object.entries(found).map(([id, q]) => chip(id, q > 1 ? q + '×' : null));
  let html = parts.join('') || `<span>${esc(C.core.mine.empty[Math.floor(Math.random() * C.core.mine.empty.length)])}</span>`;
  if (stairsAt) html += '<span class="chip gold plain">Found the way down!</span>';
  mineLog.unshift({ html, when: `Floor ${m.floor} · ${times} dig${times > 1 ? 's' : ''}` });
  mineLog = mineLog.slice(0, 6);
  if (full.size) toast(`Barn is full of ${[...full].map(itemName).join(', ')}. The extra went to Lost & found in your Bag.`);
  if (found.starshard) toast('A Star Shard! It hums faintly in your hand.', 'lvl', 4200);
  maybeEncounter('mine', times);
}
function descend() {
  const m = state.mine;
  if (!m.stairs || m.floor >= mineMax()) return;
  const next = m.floor + 1, need = mineGate(next);
  if (lvl('mining') < need) { toast(`Hard rock blocks the way. You need Mining ${need} to reach floor ${next}.`); return; }
  m.floor = next; m.stairs = false;
  if (next > m.deepest) { m.deepest = next; addXP('mining', next <= 30 ? 8 * next : 60); toast(`New depth: floor ${next}`, 'lvl'); maybeDelve(next); }
  mineLog.unshift({ html: `<span>You climb down to floor ${next}.</span>`, when: '' });
  mineLog = mineLog.slice(0, 6);
}
function elevator(floor) {
  if (floor > state.mine.deepest || !mineCheckpoints().includes(floor)) return;
  state.mine.floor = floor; state.mine.stairs = false;
  mineLog.unshift({ html: `<span>The old lift creaks down to floor ${floor}.</span>`, when: '' });
}

/* Fishing */
const fishing = { phase: 'idle', fish: null, zone: [0, 0], speed: 1, start: 0, offset: 0, timers: [], raf: 0, msg: '', bait: 'worm' };
let catchLog = [];
const BAITS = ['worm', 'lure', 'glowbait'];
function spotOpen(s) { return lvl('fishing') >= s.lvl && unlocked(s.unlock); }
function clearFishTimers() { fishing.timers.forEach(clearTimeout); fishing.timers = []; cancelAnimationFrame(fishing.raf); }
function fishButton() {
  if (fishing.phase === 'idle' || fishing.phase === 'result') return cast();
  if (fishing.phase === 'waiting') { fishing.msg = 'Not yet. Wait for the bobber to dip…'; syncFishDom(); return; }   // an early tap costs nothing
  if (fishing.phase === 'bite') { fightHold(true); setTimeout(() => fightHold(false), 350); }   // a tap without a press (Enter): a short pull
}
function cast() {
  recordMove('fish-cast');
  const sp = I.spot[state.spot];
  if (!spotOpen(sp)) return;
  let bait = state.bait;
  if (!have(bait)) {
    const other = BAITS.find(b => have(b));
    if (other) { bait = state.bait = other; renderView(); }
    else { toast("You're out of bait. Buy worms in Town, or dig them up in the Sunny Meadow."); return; }
  }
  takeItem(bait, 1);
  fishing.bait = bait;
  clearFishTimers();
  fishing.phase = 'waiting';
  fishing.msg = 'Waiting for a bite…';
  syncFishDom(); updateBaitCounts();
  play('cast'); setTimeout(() => ripple($('#pond')), 220);
  if (!ENGINE) fishing.timers.push(setTimeout(bite, 500 + Math.random() * 900));   // on the server the bite is its own move
  commit();
}
function bite() {
  recordMove('fish-bite');
  const sp = I.spot[state.spot], fl = lvl('fishing');
  const lure = fishing.bait === 'lure', glow = fishing.bait === 'glowbait', fog = weather().id === 'foggy';
  const table = sp.fish.map(([id, w, r]) => {
    if (r >= 2) w *= (lure ? 2 : 1) * (1 + fl * 0.02) * (fog ? 1.4 : 1);
    if (r >= 3 && glow) w *= 1.5;
    if (r >= 3) w *= placeLuck(sp.id);
    if (r === 5 && glow) w *= 4;
    if (r === 5) w *= 1 + perkVal('luckyhook') / 100;
    return [id, w, r];
  });
  let [id, , r] = pickWeighted(table);
  const legend = sp.fish.find(f => f[2] === 5), pk = 'fish:' + sp.id;
  if (legend) {
    if (r === 5) state.pity[pk] = 0;
    else if ((state.pity[pk] = (state.pity[pk] || 0) + 1) >= PITY.legendary) { [id, , r] = legend; state.pity[pk] = 0; }
  }
  const relaxed = state.opts && state.opts.relaxedFish;
  const R = C.core.rarity[r];
  // the line's strength (the old green zone's width): lures, level, the Steady perk and buffs make a fish fight less
  const width = Math.min(relaxed ? 72 : 62, R.zone + Math.min(12, fl * 0.5) + (lure ? 8 : 0) + (buffOn('steady') ? 10 : 0) + perkVal('steady') + charmFx('zone') + (relaxed ? 14 : 0));
  Object.assign(fishing, { fish: { id, r }, zone: [0, width], speed: R.speed * (relaxed ? 0.65 : 1), phase: 'bite' });
  fishing.msg = `<span>Bite!</span><span class="muted">${r === 5 ? 'The line screams. Something enormous!' : r >= 3 ? 'Something big is pulling hard.' : r === 2 ? 'A strong tug.' : 'A nibble.'} Hold to reel.</span>`;
  syncFishDom();
  play('bite'); ripple($('#pond'));
  if (!ENGINE) fightStart();
}
/* The fight (Max: "fishing mini game stinks"). Once it bites, hold the button to reel it in. Every so often the fish
   runs: keep holding and the line pulls tight until it snaps, so let go and let it run, then reel again. Leave the
   line slack too long and it slips the hook; don't touch it at all and it swims off. Rarer fish run more often and
   pull harder; a stronger line (the width above) makes every fish fight less. It's all on the phone: the server only
   hears caught or not, as it always did. Tuned so an attentive player lands commons every time and a legend about
   one in five without a lure, most of the time with one (tools: scratchpad fishsim). */
const FIGHT = { reel: 34, back: 6, ease: 60, rest: 15, pull: 46, slack: 1.6, hook: 3.5 };
function fightStart() {
  const relaxed = !!(state.opts && state.opts.relaxedFish), t = performance.now();
  fishing.fight = { T: 0, dist: 100, hold: false, hooked: false, run: 0, next: 0.9 + Math.random() * 0.8, slack: 0, last: t, msg: '',
    give: clamp(34 / Math.max(8, fishing.zone[1]), 0.5, 1.5) * (relaxed ? 0.6 : 1), sp: fishing.speed,
    slackMax: FIGHT.slack * (relaxed ? 2 : 1), hookBy: t + FIGHT.hook * 1000 * (relaxed ? 2 : 1) };
  const f = $('#fw-fish'); if (f) { f.innerHTML = pic(fishing.fish.id, 22 + fishing.fish.r * 4); f.dataset.r = fishing.fish.r; }
  fightDraw();
  fishing.raf = requestAnimationFrame(fightTick);
}
function fightHold(on) {
  const F = fishing.fight;
  if (!F || fishing.phase !== 'bite') return;
  if (on && !F.hooked) { F.hooked = true; F.last = performance.now(); }
  F.hold = !!on;
  const b = $('#cast-btn'); if (b) b.classList.toggle('holding', F.hold);
}
function fightTick(t) {
  const F = fishing.fight;
  if (!F || fishing.phase !== 'bite') return;
  const dt = Math.min(0.05, Math.max(0, (t - F.last) / 1000)); F.last = t;
  if (!F.hooked) { if (t > F.hookBy) return fightEnd(false, 'It got away. Hold the button when it bites.', true); }
  else {
    // the fish rests, then runs for a moment
    if (F.run > 0) { F.run -= dt; if (F.run <= 0) F.next = (1.1 + Math.random() * 1.3) / F.sp; }
    else if ((F.next -= dt) <= 0) { F.run = (0.35 + Math.random() * 0.45) * F.sp; ripple($('#pond')); if (navigator.vibrate) try { navigator.vibrate(25); } catch (_) {} }
    const running = F.run > 0;
    if (F.hold) { F.T += (running ? FIGHT.pull : FIGHT.rest) * F.sp * F.give * dt; F.dist -= FIGHT.reel * (running ? 0.25 : 1) * dt; }
    else { F.T -= FIGHT.ease * dt; if (running) F.dist += FIGHT.back * F.sp * dt; }
    F.T = Math.max(0, F.T); F.dist = Math.min(100, F.dist);
    if (F.hold) F.slack = 0; else if (F.T <= 0 && !running) F.slack += dt;   // letting it run is right, not slack
    if (F.T >= 100) return fightEnd(false, 'Snap! The line broke. Let go when it runs.');
    if (F.slack >= F.slackMax) return fightEnd(false, 'The line went slack and it slipped the hook.');
    if (F.dist <= 0) return fightEnd(true);
  }
  fightDraw();
  fishing.raf = requestAnimationFrame(fightTick);
}
function fightDraw() {
  const F = fishing.fight, el = $('#fight');
  if (!F || !el) return;
  el.dataset.on = '1';
  el.dataset.lv = F.T >= 80 ? 'hot' : F.T >= 55 ? 'warm' : 'ok';
  el.dataset.run = F.run > 0 ? '1' : '';
  el.style.setProperty('--t', (F.T / 100).toFixed(3));
  el.style.setProperty('--d', (F.dist / 100).toFixed(3));
  const pond = $('#pond'); if (pond) pond.dataset.run = F.run > 0 ? '1' : '';
  const msg = !F.hooked ? 'Bite! Hold to reel' : F.run > 0 ? (F.hold ? 'It\'s running! Let go!' : 'Let it run…') : F.slack > 0.5 ? 'Slack line! Reel!' : F.hold ? 'Reeling in…' : 'Hold to reel';
  if (msg !== F.msg) { F.msg = msg; const st = $('#fish-status'); if (st) st.innerHTML = `<span class="${F.run > 0 && F.hold ? 'fs-run' : ''}">${msg}</span>`; }
}
function fightEnd(hit, msg, escaped) {
  cancelAnimationFrame(fishing.raf); fishing.fight = null;
  const b = $('#cast-btn'); if (b) b.classList.remove('holding');
  const pond = $('#pond'); if (pond) pond.dataset.run = '';
  if (escaped) { clearFishTimers(); fishing.phase = 'result'; fishing.msg = msg; syncFishDom(); play('miss'); return; }   // never hooked: no reel, as before
  reelResult(hit, msg);
}
// whether it was landed is the phone's call (it's a game of hands); which fish it was, the server rolled at the bite
function reelResult(hit, why) {
  recordMove('fish-reel', { hit: !!hit });
  if (!fishing.fish) return;
  clearFishTimers();
  fishing.phase = 'result';
  if (hit) {
    const { id, r } = fishing.fish;
    const name = itemName(id);
    const firstLegend = I.legendary.has(id) && !state.got[id];
    // Full Creel (a perk): the catch brings in more of its kind, one bait for each extra; legends and boots come alone
    const extra = r === 5 || id === 'boot' || !fishing.bait ? 0 : Math.max(0, Math.min(perkCount('creel') - 1, have(fishing.bait)));
    if (extra) takeItem(fishing.bait, extra);
    const got = 1 + extra;
    if (addOrStash(id, got) < got) toast(`Barn is full of ${name}. ${got > 1 ? 'The rest' : 'It'} went to Lost & found in your Bag.`);
    {
      const xp = (id === 'boot' ? 1 : C.core.rarity[r].xp) * got;
      addXP('fishing', xp);
      if (I.items[id].t === 'fish' && id !== 'boot') state.stats.fish += got;
      notePlace(state.spot, got, { [id]: got });
      const article = got > 1 ? `${got}× ` : r === 5 ? 'the legendary ' : r >= 3 ? 'a rare ' : /^[AEIOU]/.test(name) ? 'an ' : 'a ';
      fishing.msg = `${pic(id, 32)}<span>Caught ${article}${esc(name)}!</span><span class="muted">+${xp} XP</span>`;
      catchLog.unshift({ html: `${pic(id, 24)}<span>${esc(name)}</span>`, at: state.spot, when: '+' + xp + ' XP' });
      catchLog = catchLog.slice(0, 20);
      if (firstLegend) toast(`Legendary catch: ${name}! Tobin will never believe this.`, 'lvl', 5000);
    }
    syncFishDom();
    play(r >= 3 ? 'bigcatch' : 'catch'); ripple($('#pond'));
    { const pond = $('#pond'); if (pond) floatAt(pond.getBoundingClientRect(), `${pic(id, 32)}`); }
    if (r === 5) bloom();
    commit();
  } else {
    fishing.msg = why || 'Missed. The line went slack.';
    syncFishDom();
    play('miss');
  }
}

/* Workshop and kitchen */
const recipeOpen = r => lvl('crafting') >= r.lvl && unlocked(r.unlock);
const mealOpen = m => lvl('cooking') >= m.lvl;
function maxMake(r) {
  let m = Infinity;
  for (const [id, q] of Object.entries(r.need)) m = Math.min(m, Math.floor(have(id) / q));
  const out = r.out || 1;
  const room = Math.floor((cap() - have(r.id)) / out);
  return Math.max(0, Math.min(m, room));
}
function craft(id, n) {
  const r = I.recipe[id];
  if (!r || !recipeOpen(r)) return;
  const m = Math.min(maxMake(r), perkCount('batchmake')), times = n === 'max' ? m : Math.min(+n, m);   // more than one at a time is the Batch Maker perk
  if (times <= 0) { toast('Not enough materials, or your barn is full of these.'); return; }
  for (const [nid, q] of Object.entries(r.need)) takeItem(nid, q * times);
  addItem(r.id, r.out * times);
  addXP('crafting', r.xp * times);
  state.stats.crafted += r.out * times;
  toast(`Made ${r.out * times}× ${itemName(r.id)}`);
}
function cook(id, n) {
  const r = I.meal[id];
  if (!r || !mealOpen(r) || !unlocked('kitchen')) return;
  const m = Math.min(maxMake(r), perkCount('batchmake')), times = n === 'max' ? m : Math.min(+n, m);
  if (times <= 0) { toast('Not enough ingredients, or your pantry is full of these.'); return; }
  for (const [nid, q] of Object.entries(r.need)) takeItem(nid, q * times);
  addItem(r.id, times);
  addXP('cooking', r.xp * times);
  state.stats.cooked += times;
  toast(`Cooked ${times}× ${itemName(r.id)}`);
}
/* Meals restore stamina or give a boost. Some are drinks with a bigger job (core.json meals):
   explore: that many trips where you're exploring, for 'cost' stamina (bar and bed);
   find: that many finds where you're exploring, no stamina; grow: every growing crop that many minutes ahead;
   ripen: every growing crop ready now. Field drinks (grow, ripen) are limited to fieldDrinks a day. */
const edible = id => { const m = I.meal[id]; return !!m && !!(m.stamina || m.buff || m.explore || m.find || m.grow || m.ripen); };
const isDrink = id => { const m = I.meal[id]; return !!m && !!(m.explore || m.find || m.grow || m.ripen); };
const fieldDrink = m => !!(m.grow || m.ripen);
function fieldDrinksLeft() { const d = state.drinks; return (C.core.fieldDrinks || 4) - (d && d.day === dayKey() ? d.n : 0); }
function eat(id) {
  const m = I.meal[id];
  if (!m || !have(id) || !edible(id)) return false;
  syncStamina();
  if (m.explore) return drinkCider(id, m);
  if (m.find) return drinkFind(id, m);
  if (fieldDrink(m)) return drinkField(id, m);
  if (m.stamina && state.stamina >= maxStamina() * 2 && !m.buff) { toast("You're too full to eat another bite."); return false; }
  takeItem(id, 1);
  const bits = [];
  if (m.stamina) { state.stamina = Math.min(maxStamina() * 2, state.stamina + m.stamina); bits.push(`+${m.stamina} stamina`); }
  if (m.buff) { setBuff(m.buff, m.mins || 15); bits.push(`${I.buffs[m.buff].n} for ${m.mins || 15} min`); }
  toast(`${itemName(id)}: ${bits.join(', ')}`);
  return true;
}
function drinkCider(id, m) {
  const a = I.area[state.area], cost = m.cost || m.explore;
  if (!a || !areaOpen(a)) return false;
  if (staminaLeft() < cost) { toast(`${itemName(id)} needs ${fmtN(cost)} stamina. You have ${fmtN(staminaLeft())}.`); return false; }
  takeItem(id, 1);
  explore(m.explore, { trips: m.explore, cost });
  toast(`${itemName(id)}: ${fmtN(m.explore)} trips in ${a.n} for ${fmtN(cost)} stamina`);
  return true;
}
function drinkFind(id, m) {
  const a = I.area[state.area];
  if (!a || !areaOpen(a)) return false;
  takeItem(id, 1);
  const table = exploreTable(a.drops, a.id).filter(([k]) => k !== 'none');
  const found = {}, full = new Set();
  for (let k = 0; k < m.find; k++) {
    const [f] = pickWeighted(table);
    if (addItem(f, 1) === 0) { addOrStash(f, 1); full.add(f); }
    found[f] = (found[f] || 0) + 1;
  }
  addXP('foraging', a.xp * m.find);
  state.stats.explores += m.find;
  notePlace(a.id, m.find, found);
  exploreLog.unshift({ html: Object.entries(found).map(([f, q]) => chip(f, q > 1 ? q + '×' : null)).join(''), at: a.id, when: `${itemName(id)} · ${m.find} finds` });
  exploreLog = exploreLog.slice(0, 20);
  if (full.size) toast(`Barn is full of ${[...full].map(itemName).join(', ')}. The extra went to Lost & found in your Bag.`);
  else toast(`${itemName(id)}: ${fmtN(m.find)} finds in ${a.n}, no stamina used`);
  return true;
}
function drinkField(id, m) {
  if (fieldDrinksLeft() <= 0) { toast(`That's ${C.core.fieldDrinks || 4} field drinks today. The fields need a rest until tomorrow.`); return false; }
  const t = now(); let n = 0;
  for (const p of state.plots) {
    if (!p.crop || p.ready <= t) continue;
    p.ready = m.ripen ? t : Math.max(t, p.ready - m.grow * 60000);
    n++;
  }
  if (!n) { toast('Nothing is growing right now. Sow something first.'); return false; }
  takeItem(id, 1);
  const day = dayKey();
  state.drinks = { day, n: (state.drinks && state.drinks.day === day ? state.drinks.n : 0) + 1 };
  toast(m.ripen ? `${itemName(id)}: ${plural(n, 'plot')} ready now` : `${itemName(id)}: ${plural(n, 'plot')} ${m.grow} minutes ahead`);
  return true;
}

/* Crafted nets (workshop): cast where you're fishing and haul in that many fish of common to rare kinds. */
function useNet(id) {
  const r = I.recipes.find(x => x.id === id), sp = I.spot[state.spot];
  if (!r || !r.catch || !have(id) || !sp || !spotOpen(sp)) return false;
  const pool = sp.fish.filter(f => f[2] <= (C.core.netRarity || 3) && I.items[f[0]] && I.items[f[0]].t === 'fish' && f[0] !== 'boot' && f[1] > 0);
  if (!pool.length) return false;
  takeItem(id, 1);
  const got = {};
  let xp = 0;
  for (let k = 0; k < r.catch; k++) { const [f, , rar] = pickWeighted(pool); got[f] = (got[f] || 0) + 1; xp += C.core.rarity[rar].xp; }
  const full = new Set();
  for (const [f, q] of Object.entries(got)) { if (addOrStash(f, q) < q) full.add(f); }
  addXP('fishing', xp);
  state.stats.fish += r.catch;
  state.stats.netted = (state.stats.netted || 0) + r.catch;
  notePlace(state.spot, r.catch, got);
  catchLog.unshift({ html: Object.entries(got).map(([f, q]) => chip(f, q > 1 ? q + '×' : null)).join(''), at: state.spot, when: itemName(id) });
  catchLog = catchLog.slice(0, 20);
  toast(full.size ? `${itemName(id)}: ${fmtN(r.catch)} fish. Barn is full of ${[...full].map(itemName).join(', ')}; the extra went to Lost & found.` : `${itemName(id)}: ${fmtN(r.catch)} fish from ${sp.n}`, 'lvl');
  return true;
}

/* The bed: saves the stamina a full bar would have refilled (10-state.js) */
const bedNext = () => (C.core.bed ? C.core.bed.levels[(state.bed || 0) + 1] : null);
function buyBed() {
  const b = bedNext();
  if (!b || state.coins < b.cost) return false;
  syncStamina();
  state.coins -= b.cost;
  state.bed = (state.bed || 0) + 1;
  toast(`${b.n}: it saves up to ${fmtN(bankCap())} stamina while yours is full`, 'lvl');
  return true;
}

/* Selling */
function sell(id, n) {
  if (!I.items[id] || I.items[id].t === 'key') return 0;
  const q = n === 'all' ? have(id) : Math.min(+n, have(id));
  if (q <= 0) return 0;
  takeItem(id, q);
  const c = q * priceOf(id);
  state.coins += c;
  state.stats.earned += c;
  return c;
}

/* Townsfolk */
function curRequest(vid) { const v = I.vil[vid]; return v && v.requests ? v.requests[state.reqs[vid] || 0] || null : null; }
function canDeliver(vid) { const q = curRequest(vid); return !!q && reqMet(q.req) && hasAll(q.want) && vilAvailable(I.vil[vid]); }
function deliverRequest(vid) {
  const v = I.vil[vid], q = curRequest(vid);
  if (!q || !canDeliver(vid)) return null;
  takeAll(q.want);
  const lines = applyGive(q.give);
  addFriend(vid, C.core.friendship.request);
  state.reqs[vid] = (state.reqs[vid] || 0) + 1;
  state.stats.delivered++;
  if (state.stats.delivered % 3 === 0) gainInsp(1, 'a good neighbour');
  return { v, lines };
}
function giftReaction(vid, id) {
  const v = I.vil[vid], f = C.core.friendship;
  if ((v.loves || []).includes(id)) return ['loved', f.loved];
  if ((v.likes || []).includes(id)) return ['liked', f.liked];
  if ((v.dislikes || []).includes(id)) return ['disliked', f.disliked];
  return ['neutral', f.neutral];
}
function giveGift(vid, id) {
  if (state.gifted[vid] === dayKey() || !have(id) || I.items[id].t === 'key') return null;
  takeItem(id, 1);
  const [kind, pts] = giftReaction(vid, id);
  addFriend(vid, pts);
  state.gifted[vid] = dayKey();
  state.stats.gifts++;
  return kind;
}
function heartSceneReady(vid) {
  const v = I.vil[vid];
  return (v.hearts || []).find(h => hearts(vid) >= h.at && !(state.heartSeen[vid] || {})[h.at]) || null;
}

/* Store and merchant */
/* What a farm is worth: everything bought for it that stays (plots, barn, animals, orchard spots, casks and
   benches), at today's prices. It's the farm's hire price as a farmhand. Works on any farm, not just this one. */
function farmValue(s = state) {
  const keep = state; state = s;
  try {
    const p = C.core.plots, o = C.core.orchardSpot, ce = C.core.cellar, wb = C.core.workbench;
    let v = 0;
    for (let n = p.start; n < (s.plots || []).length; n++) v += Math.round(p.base * Math.pow(p.growth, n - p.start) / 10) * 10;
    for (let b = 1; b <= (s.barn || 0); b++) v += (C.core.barn[b] || {}).cost || 0;
    for (const a of I.animals) for (let n = 0; n < (((s.animals || {})[a.id] || {}).n || 0); n++) v += animalCost(a, n);
    if (o) for (let n = C.core.orchardSlots; n < (s.orchard || []).length; n++) v += Math.round(o.cost * Math.pow(o.grow, n - C.core.orchardSlots));
    for (let n = ce.slots; n < (s.casks || []).length; n++) v += Math.round(ce.caskCost * Math.pow(ce.caskGrow || 1, n - ce.slots) / 10) * 10;
    for (let n = wb.slots; n < (s.bench || []).length; n++) v += Math.round(wb.slotCost * Math.pow(wb.slotGrow || 1, n - wb.slots));
    const fh = C.core.farmhands;
    if (fh) for (let n = 0; n < (s.bunk || 0); n++) v += Math.round(fh.bunkCost * Math.pow(fh.bunkGrow, n));
    const st = C.core.stair;
    if (st) for (let n = 1; n <= (s.stair || 0); n++) v += Math.round(st.cost * Math.pow(st.grow, n - 1));
    if (C.core.bed) for (let n = 1; n <= (s.bed || 0); n++) v += (C.core.bed.levels[n] || {}).cost || 0;
    if (C.army) v += armyValue(s);
    return v;
  } finally { state = keep; }
}
function plotCost() { const p = C.core.plots; return Math.round(p.base * Math.pow(p.growth, state.plots.length - p.start) / 10) * 10; }
function buyStore(id) {
  const s = C.core.store.find(x => x.id === id);
  if (!s || !unlocked(s.unlock) || state.coins < storePrice(s)) return false;
  const got = addItem(s.item, s.qty);
  if (!got) { toast(`Your barn is full of ${itemName(s.item)}.`); return false; }
  state.coins -= storePrice(s);
  toast(`Bought ${got}× ${itemName(s.item)}`);
  return true;
}
function ensureMerchant() {
  if (!unlocked('merchant')) return;
  const key = dayKey();
  if (state.merchant && state.merchant.day === key) return;
  const rnd = seeded('saffi-' + key);
  const pool = shuffled(C.core.merchant.pool, rnd).slice(0, 4);
  const wants = C.core.merchant.wants;
  state.merchant = { day: key, stock: pool.map(p => Object.assign({ sold: false }, p)), want: wants[Math.floor(rnd() * wants.length)], sold: 0 };
}
function merchantBuy(i) {
  ensureMerchant();
  const s = state.merchant.stock[i];
  if (!s || s.sold || state.coins < s.price) return false;
  const got = addItem(s.item, s.qty);
  if (!got) { toast('Your barn has no room for that.'); return false; }
  state.coins -= s.price; s.sold = true;
  toast(pickLine(I.merchant.sold) || 'Pleasure doing business!');
  return true;
}
function merchantSell() {
  ensureMerchant();
  const id = state.merchant.want;
  const n = Math.min(have(id), 10 - (state.merchant.sold || 0));
  if (n <= 0) return 0;
  takeItem(id, n);
  const c = n * priceOf(id) * 2;
  state.coins += c; state.stats.earned += c; state.merchant.sold = (state.merchant.sold || 0) + n;
  toast(`${pickLine(I.merchant.bought) || 'A fine trade.'} +${fmtN(c)} coins`);
  return c;
}
const pickLine = arr => (arr && arr.length ? fill(arr[Math.floor(Math.random() * arr.length)]) : '');

/* Daily chores */
function ensureChores() {
  const key = dayKey();
  if (state.chores && state.chores.day === key) return;
  const rnd = seeded('chores-' + key);
  const pool = shuffled(C.core.chores.filter(c => unlocked(c.unlock)), rnd).slice(0, 3);
  const scale = 1 + Math.floor(Object.values(state.xp).reduce((a, x) => a + levelInfo(x).lvl, 0) / 15) * 0.5;
  state.chores = { day: key, bonus: false, list: pool.map(c => ({ id: c.id, n: Math.ceil(c.n * (c.id === 'deliver' || c.id === 'gift' ? 1 : scale)), coins: Math.round(c.coins * scale * rewardScale()), base: state.stats[c.stat] || 0, claimed: false })) };
}
function choreProgress(c) { const d = C.core.chores.find(x => x.id === c.id); return Math.min(c.n, (state.stats[d.stat] || 0) - c.base); }
function claimChore(i) {
  ensureChores();
  const c = state.chores.list[i], d = C.core.chores.find(x => x.id === c.id);
  if (!c || c.claimed || choreProgress(c) < c.n) return false;
  c.claimed = true; state.coins += c.coins;
  for (const [id, n] of Object.entries(d.items || {})) addItem(id, n);
  toast(`Chore done: +${c.coins} coins`);
  return true;
}

/* Mail */
function letterDue(l) {
  const w = l.when || {};
  if (w.chapter && !chapterDone(w.chapter)) return false;
  if (w.started && !chapterStarted(w.started)) return false;
  if (w.day && dayNumber() < w.day) return false;
  if (w.flag && !state.flags[w.flag]) return false;
  for (const [vid, n] of Object.entries(w.hearts || {})) if (hearts(vid) < n) return false;
  return true;
}
function checkMail() {
  const known = new Set(state.mail.map(m => m.id));
  for (const l of I.letters) {
    if (known.has(l.id) || !letterDue(l)) continue;
    state.mail.unshift({ id: l.id, read: false, claimed: false, at: dayStart() });   // the day it came, not the moment the box was checked
    toast(`New letter from ${vilShort(l.from)}`);
  }
}

/* Achievements */
function statValue(kind) {
  switch (kind) {
    case 'deepest': return state.mine.deepest;
    case 'besthearts': return Math.max(0, ...I.vils.map(v => hearts(v.id)));
    case 'adventures': return I.advs.filter(a => state.advDone[a.id]).length;
    case 'pages': return Object.keys(state.pages).length;
    case 'bestskill': return Math.max(...I.skills.map(s => lvl(s.id)));
    case 'fishkinds': return I.fishKinds.filter(id => state.got[id]).length;
    case 'legendary': return [...I.legendary].filter(id => state.got[id]).length;
    case 'chapters': return Object.keys(state.story.done).length;
    case 'pets': return Object.keys(state.pets || {}).length;
    case 'creatures': return Object.keys(state.bestiary || {}).length;
    case 'delves': return Object.keys(state.delvesDone || {}).length;
    // the fighting half: the army, the training yard, hunts and the Long Road
    case 'armylands': return state.army ? armyLands().length : 0;
    case 'armypower': return armyPower();
    case 'soldiers': return (state.army && state.army.trained) || 0;
    case 'besttier': return armyLands().reduce((m, sp) => Math.max(m, sp ? sp.t : 0), 0);
    case 'fightwins': return Object.values((state.combat && state.combat.wins) || {}).reduce((x, n) => x + (+n || 0), 0);
    case 'combatlvl': return myClass() ? classLevel((state.combat && state.combat.xp) || 0).lvl : 0;
    case 'huntswon': return (state.hunts && state.hunts.won) || 0;
    case 'titles': return (state.road && state.road.titles.length) || 0;
    case 'roadsteps': return Math.min(roadAt(), roadGoals().length);
    default: return state.stats[kind] || 0;
  }
}
function achGoal(a) {
  if (a.goal !== -1) return a.goal;
  return { adventures: I.advs.length, pages: I.pages.length, fishkinds: I.fishKinds.length, chapters: I.chapters.length, creatures: (C.bestiary.creatures || []).length, roadsteps: roadGoals().length }[a.stat] || 1;
}
function checkAchievements() {
  for (const a of I.ach) {
    if (state.ach[a.id] || statValue(a.stat) < achGoal(a)) continue;
    state.ach[a.id] = now();
    applyGive(a.give);
    play('feat', 0.3);
    toast(`Feat unlocked: ${a.n}`, 'lvl', 4200);
  }
}
