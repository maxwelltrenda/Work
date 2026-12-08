/* ---------- your army: Jarldoms' lands, Kingdoms at War's piece-by-piece build ----------
   Past the hedges lie fifty lands in five regions (army.json). You buy them in order, one building on each, and
   every building climbs six tiers. War buildings give stats (Attack, Defence, Spying, Watch) and hold a crew;
   a full crew adds half again. The forge lifts every stat, granaries pay coins by the hour, the shrine adds courage
   and raids. Buildings cost coins and goods from the farm (planks, stone, nails, bars); crews eat rations, which
   are food sent to the mess. So the farm is what feeds the army.
   It's all farm state (state.army), so the server replays it like any move. The server reads state.army.pow and
   state.army.shrine (supabase/army.sql) when you raid in a war, scout, or hit a village boss. */
const AC = () => C.army;
const ARMY_KEYS = ['atk', 'def', 'spy', 'watch'];
const armyBld = id => (AC().buildings || []).find(b => b.id === id) || null;
const armyStat = k => AC().stats.find(s => s.id === k) || { n: k, i: '' };
const armyLands = () => (state.army && state.army.lands) || [];
const armyPer = () => AC().perRegion || 10;
const armyRegionOf = i => Math.floor(i / armyPer());
// regions you hold land in, and the highest tier a building may reach (one past that)
const armyRegions = () => Math.ceil(armyLands().length / armyPer());
const armyTierCap = () => Math.min(6, armyRegions() + 1);
const tierName = (b, t) => (b.n[t - 1] || b.n[b.n.length - 1]);
const crewCap = (sp) => { const b = sp && armyBld(sp.b); return b && b.kind === 'war' ? AC().crew.perTier * sp.t : 0; };
/* A land further out holds stronger buildings, and they cost more (Max): each land is grow.pct% up on the one before
   (army.json). In thousandths of the first land, built in whole-number steps so the phone and the server agree. */
const GROW_T = {};
function landGrow(i, key = 'pct') {
  const T = GROW_T[key] || (GROW_T[key] = (() => {
    const g = ((AC().grow || {})[key]) || 0, out = [1000];
    for (let k = 1; k < AC().lands.length; k++) out.push(Math.round(out[k - 1] * (100 + g) / 100));
    return out;
  })());
  return T[Math.max(0, Math.min(T.length - 1, i | 0))];
}
// a forge and a war drum count only your best one, so they're the same on every land
const bldGrows = b => !!b && !(((AC().grow || {}).flat) || []).includes(b.id);
const landMul = (i, b, key) => (b && !bldGrows(b) ? 1000 : landGrow(i, key));
// a war building's stat points, and a granary's coins an hour, at a tier on land i
const bldPow = (t, i) => Math.round(AC().tiers.power[t - 1] * landGrow(i) / 1000);
const grainPerHour = (b, t, i) => Math.round(b.perHour[t - 1] * landGrow(i) / 1000);
const landMulText = i => { const m = landGrow(i) / 1000; return m < 10 ? m.toFixed(1).replace(/\.0$/, '') : String(Math.round(m)); };
// coins rounded to two figures, the way prices read
const niceCoins = x => { if (x < 100) return Math.round(x); let p = 1; while (x >= p * 100) p *= 10; return Math.round(x / p) * p; };

function armyRec() {
  if (!state.army) state.army = { lands: [], rations: 0, grainAt: 0, grainBank: 0, pow: { atk: 0, def: 0, spy: 0, watch: 0 }, shrine: 0 };
  return state.army;
}
// everything the army adds up to, from the buildings as they stand
function armyCalc(a = state.army) {
  const cr = AC().crew;
  const raw = { atk: 0, def: 0, spy: 0, watch: 0 }, crew = { atk: 0, def: 0, spy: 0, watch: 0 };
  let forge = 0, shrine = 0, men = 0, room = 0;
  const grains = [];
  const L = (a && a.lands) || [];
  for (let i = 0; i < L.length; i++) {
    const sp = L[i], b = sp && armyBld(sp.b);
    if (!b) continue;
    const t = Math.max(1, Math.min(6, sp.t | 0));
    if (b.kind === 'war') {
      const p = bldPow(t, i), cap = cr.perTier * t, f = a && a.hungry ? 0 : Math.min(1, (sp.c | 0) / cap);
      men += Math.min(cap, sp.c | 0); room += cap;
      for (const [k, v] of Object.entries(b.split)) { raw[k] += p * v; crew[k] += p * v * cr.share * f; }
    } else if (b.kind === 'forge') forge = Math.max(forge, b.pct * t);
    else if (b.kind === 'shrine') shrine = Math.max(shrine, t);
    else if (b.kind === 'granary') grains.push(grainPerHour(b, t, i));
  }
  grains.sort((x, y) => y - x);
  const gb = armyBld('granary') || {};
  const perHour = grains.slice(0, gb.max || 3).reduce((s, x) => s + x, 0);
  const pow = {};
  const worn = 1 + titleFx('armyPow') / 100;   // the Blood Moon Sovereign's title, while worn
  for (const k of ARMY_KEYS) pow[k] = Math.round((raw[k] + crew[k]) * (1 + forge / 100) * worn);
  const sum = o => ARMY_KEYS.reduce((s, k) => s + o[k], 0);
  return { raw, crew, forge, shrine, perHour, grainCap: perHour * (gb.hours || 12), pow, power: sum(pow),
    fromBuildings: Math.round(sum(raw)), fromCrews: Math.round(sum(crew)), men, room };
}
// keep the numbers the server reads in step with the buildings
function armyRecalc() {
  if (!state.army) return;
  const c = armyCalc();
  state.army.pow = c.pow;
  state.army.shrine = c.shrine;
  // the first time the army is strong enough for a new region, say so (once; an army that already was learns it quietly)
  const reach = AC().regions.filter(r => c.power >= r.power).length;
  if (state.army.reach == null) state.army.reach = reach;
  else if (reach > state.army.reach) {
    state.army.reach = reach;
    const R = AC().regions[reach - 1], nx = armyNextLand();
    toast(`Your army is strong enough for ${R.n}. ${nx && nx.region === R ? `Its first land, ${nx.n}, costs ${fmtN(nx.cost)} coins.` : `Hold every land before it and ${R.n} is next.`}`, 'lvl', 6000);
  }
}
const armyPower = () => (state.army ? armyCalc().power : 0);

/* raid damage multiplier and scouting odds: the server's rules (supabase/army.sql), here for the screens */
const armyMult = atk => 1 + Math.log(1 + Math.max(0, atk) / AC().combat.dmgScale) / Math.log(AC().combat.dmgLog);
const armyBossMult = atk => 1 + AC().combat.bossShare * (armyMult(atk) - 1);
const powerBand = p => (p < 1000 ? 'under 1k' : p < 10000 ? '1k–10k' : p < 100000 ? '10k–100k' : p < 1000000 ? '100k–1m' : '1m+');
// army power as the screens show it: multiplied by might (army.json), for Kingdoms-at-War-sized numbers. Rules never use it.
const might = p => Math.round((+p || 0) * ((AC() && AC().might) || 1));
const BAND_EDGES = { 'under 1k': [0, 1e3], '1k–10k': [1e3, 1e4], '10k–100k': [1e4, 1e5], '100k–1m': [1e5, 1e6], '1m+': [1e6, 0] };
const mightBand = b => { const e = BAND_EDGES[b]; if (!e) return b || ''; return !e[0] ? `under ${fmtShort(might(e[1]))}` : !e[1] ? `${fmtShort(might(e[0]))}+` : `${fmtShort(might(e[0]))}–${fmtShort(might(e[1]))}`; };

/* ---- land ---- */
function armyNextLand() {
  const n = armyLands().length, L = AC().lands[n];
  if (!L) return null;
  const r = AC().regions[armyRegionOf(n)];
  return { i: n, n: L.n, cost: L.c, region: r, power: r.power, first: n % armyPer() === 0 };
}
function armyBuyLand() {
  const L = armyNextLand();
  if (!L) { toast('You hold every land there is.'); return false; }
  if (state.army && armyPower() < L.power) { toast(`${L.region.n} needs ${fmtN(might(L.power))} Power first. You have ${fmtN(might(armyPower()))}.`); return false; }
  if (state.coins < L.cost) { toast(`${L.n} costs ${fmtN(L.cost)} coins.`); return false; }
  const a = armyRec();
  state.coins -= L.cost;
  a.lands.push(null);
  armyRecalc();
  toast(L.cost ? `${L.n} is yours. Build something on it.` : `${L.n} is yours: the first land past the hedges. Build on it.`, 'lvl', 3500);
  if (L.first && L.i > 0) toast(`You've pushed into ${L.region.n}. Buildings can now climb to tier ${armyTierCap()}.`, 'lvl', 5000);
  return true;
}

/* ---- buildings ---- */
// what building b (or most buildings, with no b) costs at tier t on land i: further out costs more
function buildCost(t, i = 0, b = null) {
  const T = AC().tiers, m = landMul(i, b), g = landMul(i, b, 'goods'), items = {};
  for (const [id, n] of Object.entries(T.items[t - 1] || {})) items[id] = Math.ceil(n * g / 1000);
  return { coins: niceCoins(T.cost[t - 1] * m / 1000), items };
}
// coins put into a building at this tier on the first land
const spentOn = t => AC().tiers.cost.slice(0, t).reduce((s, x) => s + x, 0);
// coins put into this building (what tearing it down refunds a share of). Buildings raised before lands grew kept no count.
const spentIn = sp => (sp.s != null ? sp.s : spentOn(Math.max(1, Math.min(6, sp.t | 0))));
function armyBuild(i, id) {
  const lands = armyLands(), b = armyBld(id);
  if (!b || !(i >= 0 && i < lands.length) || lands[i]) return false;
  const c = buildCost(1, i, b), miss = costProblems(c);
  if (miss.length) { toast(`A ${tierName(b, 1)} needs ${miss.join(', ')}.`); return false; }
  payCost(c);
  lands[i] = { b: id, t: 1, c: 0, s: c.coins };
  state.army.raised = (state.army.raised || 0) + 1;
  armyRecalc();
  toast(`${b.i} ${tierName(b, 1)} built on ${AC().lands[i].n}${armyGainText(b, 1, 0, i)}`, 'lvl');
  return true;
}
function armyUpgrade(i) {
  const sp = armyLands()[i], b = sp && armyBld(sp.b);
  if (!b) return false;
  if (sp.t >= 6) { toast(`${tierName(b, 6)} is as great as it gets.`); return false; }
  if (sp.t >= armyTierCap()) { toast(`To build past tier ${sp.t}, hold land in ${(AC().regions[armyRegions()] || {}).n || 'the next region'}.`); return false; }
  if (b.kind === 'granary') armyGrainSettle();
  const c = buildCost(sp.t + 1, i, b), miss = costProblems(c);
  if (miss.length) { toast(`${tierName(b, sp.t + 1)} needs ${miss.join(', ')}.`); return false; }
  payCost(c);
  sp.s = spentIn(sp) + c.coins;
  sp.t++;
  state.army.raised = (state.army.raised || 0) + 1;
  armyRecalc();
  toast(`${b.i} ${tierName(b, sp.t - 1)} → ${tierName(b, sp.t)}${armyGainText(b, sp.t, sp.t - 1, i)}`, 'lvl');
  return true;
}
function armyDemolish(i) {
  const lands = armyLands(), sp = lands[i], b = sp && armyBld(sp.b);
  if (!b) return false;
  if (b.kind === 'granary') armyGrainSettle();
  const back = Math.floor(spentIn(sp) * AC().tiers.refund);
  state.coins += back;
  lands[i] = null;
  armyRecalc();
  toast(`Tore down the ${tierName(b, sp.t)}. ${fmtN(back)} coins back.`);
  return true;
}
// "+120 ⚔️ Attack" for going from tier `from` to tier `to` (stats before crew)
function armyGainText(b, to, from, i = 0) {
  if (b.kind === 'war') {
    const d = bldPow(to, i) - (from ? bldPow(from, i) : 0);
    return ': ' + Object.entries(b.split).map(([k, v]) => `+${fmtN(Math.round(d * v))} ${armyStat(k).i} ${armyStat(k).n}`).join(', ');
  }
  if (b.kind === 'forge') return `: every stat +${b.pct * to}% (if it's your best forge)`;
  if (b.kind === 'granary') return `: ${fmtN(grainPerHour(b, to, i))} coins an hour`;
  if (b.kind === 'shrine') return `: +${to} courage and raids (if it's your best one)`;
  return '';
}
// what a building gives at a tier, in a line
function armyDoesText(b, t, i = 0) {
  const P = bldPow(t, i);
  if (b.kind === 'war') return Object.entries(b.split).map(([k, v]) => `${fmtShort(might(P * v))} ${armyStat(k).i}`).join(' · ') + ` · crew ${AC().crew.perTier * t}`;
  if (b.kind === 'forge') return `Every stat +${b.pct * t}%`;
  if (b.kind === 'granary') return `${fmtN(grainPerHour(b, t, i))} coins an hour`;
  if (b.kind === 'shrine') return `+${t} most courage, +${t} most raids`;
  return '';
}

/* ---- crews and rations ---- */
const crewCost = (t, n) => ({ coins: AC().crew.coins[t - 1] * n, rations: AC().crew.rations[t - 1] * n });
const isFood = id => { const it = I.items[id]; return !!it && AC().crew.foodTypes.includes(it.t) && !AC().crew.notFood.includes(id); };
// what the crews eat in a day: each soldier a share of the rations it cost to train (army.json crew.upkeep)
function armyUpkeep(a = state.army) {
  let n = 0;
  for (const sp of (a && a.lands) || []) if (sp && crewCap(sp)) n += Math.min(crewCap(sp), sp.c | 0) * AC().crew.rations[Math.max(1, Math.min(6, sp.t | 0)) - 1];
  return n * (AC().crew.upkeep || 0) * (1 + titleFx('upkeep') / 100);   // the Hedge-Warden's crews eat less
}
/* The crews eat (engineTick, so the phone and the server eat at the same moments). The clock moves only when whole
   rations are eaten, so a quiet farm doesn't change between ticks. When the mess runs dry they go hungry and stop
   fighting; sending food or training starts the clock again. */
function armyEat() {
  const a = state.army; if (!a) return;
  const t = now();
  if (a.ateAt == null) { a.ateAt = t; return; }
  if (a.hungry) return;
  const per = armyUpkeep(a);
  if (!per) return;
  const whole = Math.floor(per * (t - a.ateAt) / 86400000);
  if (whole < 1) return;
  if ((a.rations || 0) >= whole) { a.rations -= whole; a.ateAt += whole * 86400000 / per; return; }
  a.rations = 0; a.hungry = true; a.ateAt = t;
  toast('Your crews have eaten the mess bare. They won\'t fight until you send food.', 'lvl', 6000);
}
// fed again: the clock starts from now
function armyEatRestart() { const a = state.army; if (!a) return; if (a.hungry && a.rations > 0) { a.hungry = false; a.ateAt = now(); armyRecalc(); } }
const rationsLast = (a = state.army) => { const per = armyUpkeep(a); return per ? ((a && a.rations) || 0) / per * 86400000 : Infinity; };   // ms the mess lasts
const rationsOf = id => Math.round(Math.max(1, Math.round((I.items[id].s || 1) / AC().crew.ration)) * (1 + eventFx('rations') / 100));
function armyFeed(id, n) {
  if (!isFood(id)) return false;
  const have_ = have(id);
  const q = n === 'all' ? have_ : Math.min(have_, Math.floor(+n || 0));
  if (q <= 0) return false;
  takeItem(id, q);
  armyRec().rations += q * rationsOf(id);
  state.army.fed = (state.army.fed || 0) + q * rationsOf(id);
  armyEatRestart();
  toast(`Sent ${q}× ${itemName(id)} to the mess: +${fmtN(q * rationsOf(id))} rations`);
  return true;
}
// every crop you have (none you've locked) goes to the mess
function armyFeedCrops() {
  let got = 0, kinds = 0;
  for (const id of Object.keys(state.inv)) {
    if (I.items[id].t !== 'crop' || !isFood(id) || (state.locked || {})[id]) continue;
    const q = have(id); if (!q) continue;
    takeItem(id, q); got += q * rationsOf(id); kinds++;
  }
  if (!got) { toast('No crops to send (locked ones stay put).'); return false; }
  armyRec().rations += got;
  state.army.fed = (state.army.fed || 0) + got;
  armyEatRestart();
  toast(`Sent ${plural(kinds, 'kind')} of crops to the mess: +${fmtN(got)} rations`);
  return true;
}
// how many soldiers a building could still take, and what training them all would cost
function trainPlan(only) {
  const plan = []; let coins = 0, rations = 0;
  let c = state.coins, r = (state.army && state.army.rations) || 0;
  armyLands().forEach((sp, i) => {
    if (!sp || (only != null && only !== i)) return;
    const free = crewCap(sp) - (sp.c | 0);
    if (free <= 0) return;
    const one = crewCost(sp.t, 1);
    const n = Math.min(free, one.coins ? Math.floor(c / one.coins) : free, one.rations ? Math.floor(r / one.rations) : free);
    if (n <= 0) return;
    plan.push({ i, n }); c -= one.coins * n; r -= one.rations * n; coins += one.coins * n; rations += one.rations * n;
  });
  return { plan, coins, rations, n: plan.reduce((s, p) => s + p.n, 0) };
}
function armyTrain(only) {
  const a = state.army; if (!a) return false;
  const P = trainPlan(only);
  if (!P.n) {
    const free = armyLands().some((sp, i) => sp && (only == null || only === i) && crewCap(sp) > (sp.c | 0));
    toast(free ? `Not enough coins or rations. Send food to the mess for rations.` : 'Every crew is full. Upgrade a building to make room.');
    return false;
  }
  armyEat();
  if (!armyUpkeep(a)) a.ateAt = now();   // the first mouths to feed: eating starts now, not when the army was raised
  for (const p of P.plan) a.lands[p.i].c = (a.lands[p.i].c | 0) + p.n;
  a.trained = (a.trained || 0) + P.n;
  state.coins -= P.coins; a.rations -= P.rations;
  armyRecalc();
  toast(`Trained ${fmtN(P.n)} soldiers (${fmtN(P.coins)} coins, ${fmtN(P.rations)} rations)`, 'lvl');
  return true;
}

/* ---- granaries ---- */
function armyGrainNow() {
  const a = state.army; if (!a) return 0;
  const c = armyCalc(a);
  if (!c.perHour) return Math.floor(a.grainBank || 0);
  const h = Math.max(0, now() - (a.grainAt || now())) / 3600e3;
  return Math.floor(Math.min(c.grainCap, (a.grainBank || 0) + c.perHour * h));
}
// bank what's grown so far, so a change to the granaries doesn't pay or lose hours it shouldn't
function armyGrainSettle() { const a = state.army; if (!a) return; a.grainBank = armyGrainNow(); a.grainAt = now(); }
function armyCollect() {
  const a = state.army, n = armyGrainNow();
  if (!a || n <= 0) { toast('The granaries are empty. Come back in a while.'); return false; }
  state.coins += n; a.grainBank = 0; a.grainAt = now();
  toast(`🌾 +${fmtN(n)} coins from the granaries`);
  return true;
}

/* what the farm's army is worth (part of farmValue): land and the coins in every building */
function armyValue(s) {
  const a = s.army; if (!a || !Array.isArray(a.lands)) return 0;
  let v = 0;
  a.lands.forEach((sp, i) => { v += (AC().lands[i] || { c: 0 }).c; if (sp && armyBld(sp.b)) v += spentIn(sp); });
  return v;
}

/* ---------- screens: Village > Army ---------- */
function viewArmy() {
  if (!C.army) return '<div class="card"><p class="sub">The army is on its way.</p></div>';
  if (!state.army) {
    const L = AC().lands[0];
    return `<div class="card join-card army-intro"><span class="emo" style="--s:44px">🚩</span><h2>Claim your first land</h2>
      <div class="perk-tags"><span>🗺️ 50 lands</span><span>🏰 Raise buildings</span><span>⚔️ Hit harder in wars</span><span>🐉 Hit bosses harder</span></div>
      <div class="row"><button class="btn sun big" data-act="army-land">Claim ${esc(L.n)} · free</button></div></div>`;
  }
  const c = armyCalc();
  const tiles = ARMY_KEYS.map(k => `<div class="army-stat"><span>${armyStat(k).i}</span><b class="num">${fmtShort(might(c.pow[k]))}</b><small>${esc(armyStat(k).n)}</small></div>`).join('');
  const power = `<div class="card army-power"><div class="row between"><h2>Power</h2><b class="army-big num">${fmtN(might(c.power))}</b></div>
    <div class="army-stats">${tiles}</div>
    <div class="rw-row army-mults"><span class="rw">⚔️ Raids <b>×${armyMult(c.pow.atk).toFixed(1)}</b></span><span class="rw">🐉 Bosses <b>×${armyBossMult(c.pow.atk).toFixed(1)}</b></span>${c.shrine ? `<span class="rw">🥁 <b>+${c.shrine}</b> courage</span>` : ''}</div>
    ${socialOn() ? `<div class="row">${rankingsButton('army')}</div>` : ''}</div>`;
  const P = trainPlan();
  const a = state.army;
  const eats = armyUpkeep(), lasts = rationsLast();
  const mess = `<div class="card army-mess${a.hungry ? ' hungry' : ''}"><div class="row between"><h2>The mess</h2><span class="chip plain">🍞 ${fmtN(a.rations || 0)} rations</span></div>
    ${a.hungry ? '<div class="mess-hungry">🍽️ Hungry! Your crews won\'t fight until you send food.</div>' : eats ? `<div class="perk-tags start"><span>🍖 ${fmtN(Math.ceil(eats))} a day</span><span class="${lasts < 12 * 3600e3 ? 'low' : ''}">⏳ ${lasts === Infinity ? 'plenty' : fmtT(lasts / 1000)} left</span></div>` : ''}
    ${c.room ? `<div class="row between"><span class="sub">🪖 Crews</span><span class="num">${fmtN(c.men)} / ${fmtN(c.room)}</span></div>${progressBar(c.men, c.room)}` : '<div class="perk-tags start"><span>🏰 Build to hold crews</span><span>🪖 Full crew: +${Math.round(AC().crew.share * 100)}%</span></div>'}
    <div class="row"><button class="btn small ghost" data-act="army-mess">Send food</button>
    ${c.room > c.men ? `<button class="btn small${P.n ? ' sun' : ''}" data-act="army-train" ${P.n ? '' : 'disabled'}>${P.n ? `Train ${fmtN(P.n)} (${fmtN(P.coins)} coins, ${fmtN(P.rations)} rations)` : 'Train crews: need coins and rations'}</button>` : ''}</div></div>`;
  const grain = c.perHour ? (() => { const g = armyGrainNow(); return `<div class="card army-grain"><div class="row between"><h2>🌾 Granaries</h2><span class="chip plain">${fmtN(c.perHour)} an hour</span></div>
    <p class="sub">${fmtN(g)} of ${fmtN(c.grainCap)} coins waiting${g >= c.grainCap ? ': full, collect them' : ''}.</p>
    <div class="row"><button class="btn small${g > 0 ? ' sun' : ''}" data-act="army-grain" ${g > 0 ? '' : 'disabled'}>Collect</button></div></div>`; })() : '';
  return power + mess + grain + armyLandsHTML() + raidsHTML();
}
function armyLandsHTML() {
  const lands = armyLands(), next = armyNextLand(), out = [];
  const last = Math.min(AC().regions.length - 1, armyRegionOf(Math.max(0, lands.length - 1)) + (next && next.first ? 1 : 0));
  for (let r = 0; r <= last; r++) out.push(landRegion(r));
  if (lands.length >= AC().lands.length) out.push('<p class="sub">Every land from the hedges to the Moon\'s Throne is yours.</p>');
  return out.join('');
}
// a land's sheet: build on it, or look after what's there
function armySpotSheet(i) {
  const sp = armyLands()[i], L = AC().lands[i];
  if (!L || i >= armyLands().length) return;
  if (!sp) {
    const c = buildCost(1, i), miss = costProblems(c);
    const rows = AC().buildings.map(b => { const cb = buildCost(1, i, b), flat = i > 0 && !bldGrows(b);
      return `<div class="store-item">${bldPic(b, 44, 1, regionOfLand(i))}<div class="what"><b>${esc(tierName(b, 1))}</b><small>${esc(armyDoesText(b, 1, i))}</small><small class="muted">${esc(b.blurb)}${flat ? ` Same on every land: ${esc(costText(cb))}.` : ''}</small></div>
      <button class="btn small" data-act="army-build" data-l="${i}" data-b="${b.id}" ${costProblems(cb).length ? 'disabled' : ''}>Build</button></div>`; }).join('');
    const grow = i > 0 ? `<div class="perk-tags start land-grow"><span>💪 ×${landMulText(i)} strength</span><span>🪙 ×${landMulText(i)} cost</span></div>` : '';
    openSheet(`<h2>Build on ${esc(L.n)}</h2>${grow}<p class="sub">A building here costs ${esc(costText(c))} to raise.</p>${miss.length ? needChips(c, i) : ''}${rows}
      <div class="sheet-btns"><button class="btn small ghost" data-act="sheet-close">Close</button></div>`);
    return;
  }
  const b = armyBld(sp.b); if (!b) return;
  const cap = crewCap(sp), nx = sp.t + 1;
  const up = sp.t >= 6 ? `<p class="sub">The greatest it can be.</p>`
    : nx > armyTierCap() ? `<div class="perk-tags start"><span>🔒 Tier ${nx}: land in ${esc((AC().regions[armyRegions()] || {}).n || 'the next region')}</span></div>`
    : (() => { const c = buildCost(nx, i, b), miss = costProblems(c); return `<div class="army-up"><b>Next: ${esc(tierName(b, nx))}</b><small>${esc(armyDoesText(b, nx, i))}</small><small class="muted">${esc(costText(c))}</small>${needChips(c, i)}
        <button class="btn small${miss.length ? '' : ' sun'}" data-act="army-up" data-l="${i}" ${miss.length ? 'disabled' : ''}>Upgrade</button></div>`; })();
  const P = trainPlan(i), one = crewCost(sp.t, 1);
  const crew = cap ? `<div class="army-crew"><div class="row between"><b>Crew</b><span class="num">${sp.c | 0}/${cap}</span></div><div class="bar"><i style="--p:${Math.min(1, (sp.c | 0) / cap).toFixed(3)}"></i></div>
      <div class="perk-tags start"><span>🪖 ${fmtN(one.coins)}c + 🍞 ${fmtN(one.rations)} each</span><span>Full: +${Math.round(AC().crew.share * 100)}%</span></div>
      ${(sp.c | 0) < cap ? `<button class="btn small" data-act="army-train" data-l="${i}" ${P.n ? '' : 'disabled'}>${P.n ? `Train ${P.n}` : 'Need coins and rations'}</button>` : ''}</div>` : '';
  openSheet(`<div class="sheet-head">${bldPic(b, 64, sp.t, regionOfLand(i))}<div><h2>${esc(tierName(b, sp.t))}</h2><p class="muted">${esc(L.n)} · tier ${sp.t} of 6${i > 0 && bldGrows(b) ? ` · 💪 ×${landMulText(i)}` : ''}</p></div></div>
    <p class="sub">${esc(b.blurb)}</p><p class="sub"><b>Now:</b> ${esc(armyDoesText(b, sp.t, i))}</p>${crew}${up}
    <div class="sheet-btns"><button class="btn small ghost" data-act="army-down-ask" data-l="${i}">Tear down</button><button class="btn small ghost" data-act="sheet-close">Close</button></div>`);
}
function armyDownAsk(i) {
  const sp = armyLands()[i], b = sp && armyBld(sp.b); if (!b) return;
  const back = Math.floor(spentIn(sp) * AC().tiers.refund);
  openSheet(`<h2>Tear down the ${esc(tierName(b, sp.t))}?</h2><p class="sub">You get ${fmtN(back)} coins back (${Math.round(AC().tiers.refund * 100)}% of the coins put in). The goods and ${sp.c ? `its ${sp.c} soldiers` : 'its crew'} are gone for good.</p>
    <div class="sheet-btns"><button class="btn small ghost" data-act="army-spot" data-l="${i}">Keep it</button><button class="btn small" data-act="army-down" data-l="${i}">Tear it down</button></div>`);
}
function armyMessSheet() {
  const foods = Object.keys(state.inv).filter(id => isFood(id) && have(id) > 0).sort((x, y) => rationsOf(y) * have(y) - rationsOf(x) * have(x));
  const crops = foods.some(id => I.items[id].t === 'crop' && !(state.locked || {})[id]);
  openSheet(`<div class="row between"><h2>Send food to the mess</h2><span class="chip plain">🍞 ${fmtN((state.army || {}).rations || 0)}</span></div><div class="perk-tags start"><span>🍞 1 per ${AC().crew.ration}c of food</span><span>🍲 Meals go furthest</span></div>
    ${crops ? '<div class="row"><button class="btn small sun" data-act="army-feed-crops">Send every crop</button></div>' : ''}
    ${foods.length ? foods.map(id => `<div class="store-item">${pic(id, 32)}<div class="what"><b>${esc(itemName(id))}</b><small>${fmtN(have(id))} · ${fmtN(rationsOf(id))} ration${rationsOf(id) > 1 ? 's' : ''} each</small></div>
      <button class="btn small ghost" data-act="army-feed" data-id="${id}" data-n="1">1</button><button class="btn small" data-act="army-feed" data-id="${id}" data-n="all">All</button></div>`).join('')
    : '<p class="sub">No food in your bag. Crops, fruit, fish, eggs, milk and meals all feed the army.</p>'}
    <div class="sheet-btns"><button class="btn small ghost" data-act="sheet-close">Close</button></div>`);
}
// the Home tile's line and dot
function armyTileLine() {
  if (!state.army) return 'Claim your first land past the hedges';
  const c = armyCalc(), g = c.perHour ? armyGrainNow() : 0;
  if (state.army.hungry) return '🍽️ Crews hungry: send food';
  return `Power ${fmtShort(might(c.power))}${g ? ` · 🌾 ${fmtN(g)} waiting` : ''}`;
}
const armyTileDot = () => { if (!state.army) return false; if (state.army.hungry) return true; const c = armyCalc(); return !!(c.perHour && armyGrainNow() >= c.grainCap); };

/* ---------- farm raids: attack, steal and scout other farms outside wars (supabase/farm_raids.sql) ----------
   Only farms with an army raid or get raided. The server keeps every rule (odds, the strongbox, protections, the
   same raid and scout bars as village wars) and the coins: the raider's arrive as a grant played here; the farm hit
   loses its share at its next save. */
const fr = { targets: null, me: null, energy: null, log: null, at: 0, busy: false, loading: false };
async function loadRaids(force) {
  if (!socialOn() || !state.army || fr.loading || (!force && Date.now() - fr.at < 20000)) return;
  fr.loading = true;
  try {
    const [t, l] = await Promise.all([rpc('farm_raid_targets'), rpc('farm_raid_log')]);
    if (!t || !Array.isArray(t.targets)) throw new Error('The raid list did not come back. Try again in a moment.');
    fr.targets = t.targets; fr.me = t.me; fr.energy = t.energy; fr.log = l || []; fr.err = '';
  } catch (e) { fr.err = String((e && e.message) || e); }
  fr.at = Date.now();   // a failed look waits like a good one: never ask again on every redraw
  fr.loading = false;
  if (state.tab === 'town' && sub('town') === 'army') renderView();
}
async function farmRaid(id, kind) {
  if (fr.busy) return;
  fr.busy = true; renderView();
  try {
    const r = await rpc('farm_raid', { p_target: id, p_kind: kind });
    if (r.energy) fr.energy = r.energy;
    if (r.grant) { doMove('grant', { g: String(r.grant), c: r.coins || 0, xp: r.xp || 0, why: 'farmraid' }); commit(); }
    if (kind === 'scout' && r.won && r.report) raidReportSheet(r);
    else if (kind === 'scout') { play('thud'); toast(`${r.name}'s watch caught your scouts (${r.chance}% odds). They know it was you.`, '', 4500); }
    else if (r.won) { play('crit'); toast(r.coins ? `${kind === 'attack' ? 'You raided' : 'You slipped into'} ${r.name}'s farm: +${fmtN(r.coins)} coins, +${r.spoils} War Spoils${kind === 'steal' ? '. Nobody saw you.' : ''}` : `You got in, but everything ${r.name} has is in their strongbox.`, 'lvl', 4500); }
    else { play('thud'); toast(kind === 'attack' ? `${r.name} drove you off (${r.chance}% odds).` : `${r.name}'s watch caught you stealing (${r.chance}% odds). They know it was you.`, '', 4500); }
  } catch (e) { toast(String(e.message || e)); }
  fr.busy = false;
  await loadRaids(true);
  if (typeof loadWar === 'function') loadWar();
}
function raidReportSheet(r) {
  const p = r.report;
  openSheet(`<h2>Scouted: ${esc(r.name)}</h2><p class="sub">Battle level ${p.lvl} · your scouts had ${r.chance}% odds</p>
    <div class="stats"><div class="stat"><b>${fmtN(p.coins)}</b><span>coins on hand</span></div><div class="stat"><b>${fmtN(p.exposed)}</b><span>outside the strongbox (${fmtN(p.safe)} is safe)</span></div></div>
    <div class="army-stats">${ARMY_KEYS.map(k => `<div class="army-stat"><span>${armyStat(k).i}</span><b class="num">${fmtN(p[k])}</b><small>${esc(armyStat(k).n)}</small></div>`).join('')}</div>
    <p class="sub">Your odds now: ⚔️ attack ${p.attack_chance}% (takes 8–15% of what's outside the strongbox, and they'll know it was you) · 🕯️ steal ${p.steal_chance}% (3–8%, and nobody knows if you get away).</p>
    <div class="sheet-btns"><button class="btn small" data-act="fr-go" data-id="${esc(r.target)}" data-k="attack">Attack</button><button class="btn small ghost" data-act="fr-go" data-id="${esc(r.target)}" data-k="steal">Steal</button><button class="btn small ghost" data-act="sheet-close">Later</button></div>`);
}
function raidsHTML() {
  if (!state.army) return '';
  if (!socialOn()) return '<div class="label">Raid a farm</div><div class="card"><p class="sub">Sign in to raid other players\' farms with your army.</p></div>';
  if (!fr.targets) {
    if (fr.err && Date.now() - fr.at < 20000) return `<div class="label">Raid a farm</div><div class="card"><p class="sub" style="color:var(--berry)">${esc(fr.err)}</p><div class="row"><button class="btn small ghost" data-act="fr-retry">Try again</button></div></div>`;
    loadRaids(); return '<div class="label">Raid a farm</div><div class="card"><p class="sub">Looking over the hedges…</p></div>';
  }
  const E = fr.energy || {}, busy = fr.busy ? 'disabled' : '';
  const rows = fr.targets.slice(0, 12).map(t => `<div class="war-foe fr-row"><span class="war-foe-ic">🏚️</span>
      <div class="war-foe-txt"><b>${esc(t.name)}</b><small>Level ${t.lvl} · army ${esc(mightBand(t.band))}</small>${t.why ? `<small class="fr-why">${esc(t.why)}</small>` : ''}</div>
      <div class="war-foe-btns"><button class="btn small ghost" data-act="fr-go" data-id="${esc(t.id)}" data-k="scout" ${t.scout_why || busy ? 'disabled' : ''}>Scout</button>
        <button class="btn small ghost" data-act="fr-go" data-id="${esc(t.id)}" data-k="steal" ${t.why || busy ? 'disabled' : ''}>Steal</button>
        <button class="btn small" data-act="fr-go" data-id="${esc(t.id)}" data-k="attack" ${t.why || busy ? 'disabled' : ''}>Attack</button></div></div>`).join('');
  const log = (fr.log || []).slice(0, 10).map(x => {
    const what = x.mine
      ? `You ${x.kind === 'scout' ? 'scouted' : x.kind === 'steal' ? 'stole from' : 'raided'} ${esc(x.who)}${x.won ? (x.coins ? `: +${fmtN(x.coins)}` : '') : x.kind === 'scout' ? ' and were caught' : ' and were driven off'}`
      : x.kind === 'steal' && x.won ? `Someone stole ${fmtN(x.coins)} coins` : `${esc(x.who)} ${x.kind === 'scout' ? 'was caught scouting you' : x.kind === 'steal' ? 'was caught stealing' : x.won ? `raided you: −${fmtN(x.coins)}` : 'tried to raid you and was driven off'}`;
    const good = x.mine ? x.won : !x.won;
    return `<div class="war-log-row ${good ? 'good' : 'bad'}"><span>${what}</span><small>${agoText(Date.parse(x.at))}</small></div>`;
  }).join('');
  return `<div class="label">Raid a farm</div>
    <div class="card"><p class="sub">Attack is your Attack against their Defence and takes 8–15% of the coins they hold outside their strongbox (they'll know who). Steal is your Spying against their Watch: 3–8%, and nobody knows if you get away. Scout first to see what they hold. Raids and scouts use your war bars: ${Math.floor(E.raids || 0)} raids, ${Math.floor(E.scouts || 0)} scouts.</p>
    <p class="sub">Only farms with an army raid or get raided. A tenth of every farm's worth sits in a strongbox nobody can take; new farms, much smaller armies and neighbours are safe.</p>
    ${rows || '<p class="sub">No farms to raid yet: nobody else has claimed land.</p>'}</div>
    ${log ? `<div class="label">Chronicle</div><div class="card">${log}</div>` : ''}`;
}
