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

function armyRec() {
  if (!state.army) state.army = { lands: [], rations: 0, grainAt: 0, grainBank: 0, pow: { atk: 0, def: 0, spy: 0, watch: 0 }, shrine: 0 };
  return state.army;
}
// everything the army adds up to, from the buildings as they stand
function armyCalc(a = state.army) {
  const T = AC().tiers, cr = AC().crew;
  const raw = { atk: 0, def: 0, spy: 0, watch: 0 }, crew = { atk: 0, def: 0, spy: 0, watch: 0 };
  let forge = 0, shrine = 0, men = 0, room = 0;
  const grains = [];
  for (const sp of (a && a.lands) || []) {
    const b = sp && armyBld(sp.b);
    if (!b) continue;
    const t = Math.max(1, Math.min(6, sp.t | 0));
    if (b.kind === 'war') {
      const p = T.power[t - 1], cap = cr.perTier * t, f = Math.min(1, (sp.c | 0) / cap);
      men += Math.min(cap, sp.c | 0); room += cap;
      for (const [k, v] of Object.entries(b.split)) { raw[k] += p * v; crew[k] += p * v * cr.share * f; }
    } else if (b.kind === 'forge') forge = Math.max(forge, b.pct * t);
    else if (b.kind === 'shrine') shrine = Math.max(shrine, t);
    else if (b.kind === 'granary') grains.push(b.perHour[t - 1]);
  }
  grains.sort((x, y) => y - x);
  const gb = armyBld('granary') || {};
  const perHour = grains.slice(0, gb.max || 3).reduce((s, x) => s + x, 0);
  const pow = {};
  for (const k of ARMY_KEYS) pow[k] = Math.round((raw[k] + crew[k]) * (1 + forge / 100));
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
  if (state.army && armyPower() < L.power) { toast(`${L.region.n} needs ${fmtN(L.power)} Power first. You have ${fmtN(armyPower())}.`); return false; }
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
const buildCost = t => ({ coins: AC().tiers.cost[t - 1], items: AC().tiers.items[t - 1] });
// coins put into a building at this tier (what tearing it down refunds a share of)
const spentOn = t => AC().tiers.cost.slice(0, t).reduce((s, x) => s + x, 0);
function armyBuild(i, id) {
  const lands = armyLands(), b = armyBld(id);
  if (!b || !(i >= 0 && i < lands.length) || lands[i]) return false;
  const c = buildCost(1), miss = costProblems(c);
  if (miss.length) { toast(`A ${tierName(b, 1)} needs ${miss.join(', ')}.`); return false; }
  payCost(c);
  lands[i] = { b: id, t: 1, c: 0 };
  state.army.raised = (state.army.raised || 0) + 1;
  armyRecalc();
  toast(`${b.i} ${tierName(b, 1)} built on ${AC().lands[i].n}${armyGainText(b, 1, 0)}`, 'lvl');
  return true;
}
function armyUpgrade(i) {
  const sp = armyLands()[i], b = sp && armyBld(sp.b);
  if (!b) return false;
  if (sp.t >= 6) { toast(`${tierName(b, 6)} is as great as it gets.`); return false; }
  if (sp.t >= armyTierCap()) { toast(`To build past tier ${sp.t}, hold land in ${(AC().regions[armyRegions()] || {}).n || 'the next region'}.`); return false; }
  if (b.kind === 'granary') armyGrainSettle();
  const c = buildCost(sp.t + 1), miss = costProblems(c);
  if (miss.length) { toast(`${tierName(b, sp.t + 1)} needs ${miss.join(', ')}.`); return false; }
  payCost(c);
  sp.t++;
  state.army.raised = (state.army.raised || 0) + 1;
  armyRecalc();
  toast(`${b.i} ${tierName(b, sp.t - 1)} → ${tierName(b, sp.t)}${armyGainText(b, sp.t, sp.t - 1)}`, 'lvl');
  return true;
}
function armyDemolish(i) {
  const lands = armyLands(), sp = lands[i], b = sp && armyBld(sp.b);
  if (!b) return false;
  if (b.kind === 'granary') armyGrainSettle();
  const back = Math.floor(spentOn(sp.t) * AC().tiers.refund);
  state.coins += back;
  lands[i] = null;
  armyRecalc();
  toast(`Tore down the ${tierName(b, sp.t)}. ${fmtN(back)} coins back.`);
  return true;
}
// "+120 ⚔️ Attack" for going from tier `from` to tier `to` (stats before crew)
function armyGainText(b, to, from) {
  const P = AC().tiers.power;
  if (b.kind === 'war') {
    const d = P[to - 1] - (from ? P[from - 1] : 0);
    return ': ' + Object.entries(b.split).map(([k, v]) => `+${fmtN(Math.round(d * v))} ${armyStat(k).i} ${armyStat(k).n}`).join(', ');
  }
  if (b.kind === 'forge') return `: every stat +${b.pct * to}% (if it's your best forge)`;
  if (b.kind === 'granary') return `: ${fmtN(b.perHour[to - 1])} coins an hour`;
  if (b.kind === 'shrine') return `: +${to} courage and raids (if it's your best one)`;
  return '';
}
// what a building gives at a tier, in a line
function armyDoesText(b, t) {
  const P = AC().tiers.power[t - 1];
  if (b.kind === 'war') return Object.entries(b.split).map(([k, v]) => `${fmtN(Math.round(P * v))} ${armyStat(k).i}`).join(' · ') + ` · crew ${AC().crew.perTier * t}`;
  if (b.kind === 'forge') return `Every stat +${b.pct * t}%`;
  if (b.kind === 'granary') return `${fmtN(b.perHour[t - 1])} coins an hour`;
  if (b.kind === 'shrine') return `+${t} most courage, +${t} most raids`;
  return '';
}

/* ---- crews and rations ---- */
const crewCost = (t, n) => ({ coins: AC().crew.coins[t - 1] * n, rations: AC().crew.rations[t - 1] * n });
const isFood = id => { const it = I.items[id]; return !!it && AC().crew.foodTypes.includes(it.t) && !AC().crew.notFood.includes(id); };
const rationsOf = id => Math.round(Math.max(1, Math.round((I.items[id].s || 1) / AC().crew.ration)) * (1 + eventFx('rations') / 100));
function armyFeed(id, n) {
  if (!isFood(id)) return false;
  const have_ = have(id);
  const q = n === 'all' ? have_ : Math.min(have_, Math.floor(+n || 0));
  if (q <= 0) return false;
  takeItem(id, q);
  armyRec().rations += q * rationsOf(id);
  state.army.fed = (state.army.fed || 0) + q * rationsOf(id);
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
  a.lands.forEach((sp, i) => { v += (AC().lands[i] || { c: 0 }).c; if (sp && armyBld(sp.b)) v += spentOn(Math.max(1, Math.min(6, sp.t | 0))); });
  return v;
}

/* ---------- screens: Village > Army ---------- */
function viewArmy() {
  if (!C.army) return '<div class="card"><p class="sub">The army is on its way.</p></div>';
  if (!state.army) {
    const L = AC().lands[0];
    return `<div class="card army-intro"><h2>Your army</h2>
      <p class="sub">Past the last hedge lie fifty lands in five regions, each wilder than the last. Claim them one by one, raise a building on each, and climb every building through six tiers. War buildings give your army its stats; crews fed from your farm make them stronger still.</p>
      <p class="sub">Your army fights for you in village wars and against village bosses: the stronger it is, the harder you hit and the more often you win.</p>
      <div class="row"><button class="btn sun" data-act="army-land">Claim ${esc(L.n)} (free)</button></div></div>`;
  }
  const c = armyCalc();
  const tiles = ARMY_KEYS.map(k => `<div class="army-stat"><span>${armyStat(k).i}</span><b class="num">${fmtN(c.pow[k])}</b><small>${esc(armyStat(k).n)}</small></div>`).join('');
  const parts = [`buildings ${fmtN(c.fromBuildings)}`, `crews ${fmtN(c.fromCrews)}`].concat(c.forge ? [`forge +${c.forge}%`] : []);
  const power = `<div class="card army-power"><div class="row between"><h2>Power</h2><b class="army-big num">${fmtN(c.power)}</b></div>
    <div class="army-stats">${tiles}</div>
    <p class="sub">From ${parts.join(' · ')}. In wars your raids hit ×${armyMult(c.pow.atk).toFixed(1)} as hard and bosses take ×${armyBossMult(c.pow.atk).toFixed(1)}${c.shrine ? `; your war drums add ${c.shrine} courage and ${plural(c.shrine, "raid")}` : ''}.</p>
    ${socialOn() ? `<div class="row">${rankingsButton('army')}</div>` : ''}</div>`;
  const P = trainPlan();
  const a = state.army;
  const mess = `<div class="card army-mess"><div class="row between"><h2>The mess</h2><span class="chip plain">🍞 ${fmtN(a.rations || 0)} rations</span></div>
    <p class="sub">${c.room ? `Crews: ${fmtN(c.men)} of ${fmtN(c.room)} posts filled. A full crew adds half again to its building.` : 'War buildings hold crews. Build one, then train soldiers to man it.'} Soldiers eat rations: send food from your farm.</p>
    <div class="row"><button class="btn small ghost" data-act="army-mess">Send food</button>
    ${c.room > c.men ? `<button class="btn small${P.n ? ' sun' : ''}" data-act="army-train" ${P.n ? '' : 'disabled'}>${P.n ? `Train ${fmtN(P.n)} (${fmtN(P.coins)} coins, ${fmtN(P.rations)} rations)` : 'Train crews: need coins and rations'}</button>` : ''}</div></div>`;
  const grain = c.perHour ? (() => { const g = armyGrainNow(); return `<div class="card army-grain"><div class="row between"><h2>🌾 Granaries</h2><span class="chip plain">${fmtN(c.perHour)} an hour</span></div>
    <p class="sub">${fmtN(g)} of ${fmtN(c.grainCap)} coins waiting${g >= c.grainCap ? ': full, collect them' : ''}.</p>
    <div class="row"><button class="btn small${g > 0 ? ' sun' : ''}" data-act="army-grain" ${g > 0 ? '' : 'disabled'}>Collect</button></div></div>`; })() : '';
  return power + mess + grain + armyLandsHTML() + raidsHTML();
}
function armyLandsHTML() {
  const lands = armyLands(), next = armyNextLand(), per = armyPer(), out = [];
  const last = Math.min(AC().regions.length - 1, armyRegionOf(Math.max(0, lands.length - 1)) + (next && next.first ? 1 : 0));
  for (let r = 0; r <= last; r++) {
    const R = AC().regions[r], from = r * per, owned = Math.max(0, Math.min(per, lands.length - from));
    let rows = '';
    for (let i = from; i < from + per && i < lands.length; i++) rows += armyLandRow(i);
    if (next && armyRegionOf(next.i) === r) {
      const pw = armyPower(), short = pw < next.power, poor = state.coins < next.cost;
      rows += `<div class="army-land next"><span class="al-ic">🚩</span><span class="al-body"><small>Land ${next.i + 1}</small><b>${esc(next.n)}</b>
        <i>${short ? `Needs ${fmtN(next.power)} Power (you have ${fmtN(pw)})` : `${fmtN(next.cost)} coins`}</i></span>
        <button class="btn small${!short && !poor ? ' sun' : ''}" data-act="army-land" ${short || poor ? 'disabled' : ''}>Buy</button></div>`;
    }
    out.push(`<div class="label">${esc(R.n)} <span class="muted">· ${owned}/${per}</span></div>
      ${owned ? '' : `<p class="sub army-blurb">${esc(R.blurb)}${R.power ? ` Opens at ${fmtN(R.power)} Power.` : ''}</p>`}
      <div class="army-list">${rows}</div>`);
  }
  if (lands.length >= AC().lands.length) out.push('<p class="sub">Every land from the hedges to the Moon\'s Throne is yours.</p>');
  return out.join('');
}
function armyLandRow(i) {
  const sp = armyLands()[i], L = AC().lands[i];
  if (!sp) return `<button class="army-land empty" data-act="army-spot" data-l="${i}"><span class="al-ic">＋</span><span class="al-body"><small>${esc(L.n)}</small><b>Build here</b></span></button>`;
  const b = armyBld(sp.b);
  if (!b) return '';
  const cap = crewCap(sp);
  const pips = Array.from({ length: 6 }, (_, k) => `<i class="${k < sp.t ? 'on' : k < armyTierCap() ? '' : 'locked'}"></i>`).join('');
  const P = AC().tiers.power[sp.t - 1], f = cap ? Math.min(1, (sp.c | 0) / cap) : 0;
  const right = b.kind === 'war'
    ? `<span class="al-stat">${Object.entries(b.split).map(([k, v]) => `${fmtN(Math.round(P * v * (1 + AC().crew.share * f)))}${armyStat(k).i}`).join(' ')}<small>crew ${sp.c | 0}/${cap}</small></span>`
    : `<span class="al-stat"><small>${esc(armyDoesText(b, sp.t))}</small></span>`;
  return `<button class="army-land" data-act="army-spot" data-l="${i}"><span class="al-ic">${b.i}</span><span class="al-body"><small>${esc(L.n)}</small><b>${esc(tierName(b, sp.t))}</b><span class="al-pips">${pips}</span></span>${right}</button>`;
}
// a land's sheet: build on it, or look after what's there
function armySpotSheet(i) {
  const sp = armyLands()[i], L = AC().lands[i];
  if (!L || i >= armyLands().length) return;
  if (!sp) {
    const c = buildCost(1), miss = costProblems(c);
    const rows = AC().buildings.map(b => `<div class="store-item"><span class="emo" style="--s:30px">${b.i}</span><div class="what"><b>${esc(tierName(b, 1))}</b><small>${esc(armyDoesText(b, 1))}</small><small class="muted">${esc(b.blurb)}</small></div>
      <button class="btn small" data-act="army-build" data-l="${i}" data-b="${b.id}" ${miss.length ? 'disabled' : ''}>Build</button></div>`).join('');
    openSheet(`<h2>Build on ${esc(L.n)}</h2><p class="sub">Any building costs ${esc(costText(c))} to raise${miss.length ? `. You still need ${esc(miss.join(', '))}` : ''}. Its tier and crew are what make it strong, not the land.</p>${rows}
      <div class="sheet-btns"><button class="btn small ghost" data-act="sheet-close">Close</button></div>`);
    return;
  }
  const b = armyBld(sp.b); if (!b) return;
  const cap = crewCap(sp), nx = sp.t + 1;
  const up = sp.t >= 6 ? `<p class="sub">The greatest it can be.</p>`
    : nx > armyTierCap() ? `<p class="sub">Tier ${nx} (${esc(tierName(b, nx))}) opens when you hold land in ${esc((AC().regions[armyRegions()] || {}).n || 'the next region')}.</p>`
    : (() => { const c = buildCost(nx), miss = costProblems(c); return `<div class="army-up"><b>Next: ${esc(tierName(b, nx))}</b><small>${esc(armyDoesText(b, nx))}</small><small class="muted">${esc(costText(c))}${miss.length ? ` · need ${esc(miss.join(', '))}` : ''}</small>
        <button class="btn small${miss.length ? '' : ' sun'}" data-act="army-up" data-l="${i}" ${miss.length ? 'disabled' : ''}>Upgrade</button></div>`; })();
  const P = trainPlan(i), one = crewCost(sp.t, 1);
  const crew = cap ? `<div class="army-crew"><div class="row between"><b>Crew</b><span class="num">${sp.c | 0}/${cap}</span></div><div class="bar"><i style="--p:${Math.min(1, (sp.c | 0) / cap).toFixed(3)}"></i></div>
      <small class="muted">Each soldier costs ${fmtN(one.coins)} coins and ${fmtN(one.rations)} rations. A full crew adds ${Math.round(AC().crew.share * 100)}% to this building.</small>
      ${(sp.c | 0) < cap ? `<button class="btn small" data-act="army-train" data-l="${i}" ${P.n ? '' : 'disabled'}>${P.n ? `Train ${P.n}` : 'Need coins and rations'}</button>` : ''}</div>` : '';
  openSheet(`<div class="sheet-head"><span class="emo" style="--s:40px">${b.i}</span><div><h2>${esc(tierName(b, sp.t))}</h2><p class="muted">${esc(L.n)} · tier ${sp.t} of 6</p></div></div>
    <p class="sub">${esc(b.blurb)}</p><p class="sub"><b>Now:</b> ${esc(armyDoesText(b, sp.t))}</p>${crew}${up}
    <div class="sheet-btns"><button class="btn small ghost" data-act="army-down-ask" data-l="${i}">Tear down</button><button class="btn small ghost" data-act="sheet-close">Close</button></div>`);
}
function armyDownAsk(i) {
  const sp = armyLands()[i], b = sp && armyBld(sp.b); if (!b) return;
  const back = Math.floor(spentOn(sp.t) * AC().tiers.refund);
  openSheet(`<h2>Tear down the ${esc(tierName(b, sp.t))}?</h2><p class="sub">You get ${fmtN(back)} coins back (${Math.round(AC().tiers.refund * 100)}% of the coins put in). The goods and ${sp.c ? `its ${sp.c} soldiers` : 'its crew'} are gone for good.</p>
    <div class="sheet-btns"><button class="btn small ghost" data-act="army-spot" data-l="${i}">Keep it</button><button class="btn small" data-act="army-down" data-l="${i}">Tear it down</button></div>`);
}
function armyMessSheet() {
  const foods = Object.keys(state.inv).filter(id => isFood(id) && have(id) > 0).sort((x, y) => rationsOf(y) * have(y) - rationsOf(x) * have(x));
  const crops = foods.some(id => I.items[id].t === 'crop' && !(state.locked || {})[id]);
  openSheet(`<h2>Send food to the mess</h2><p class="sub">Food becomes rations, one for every ${AC().crew.ration} coins it's worth (at least one). Meals and fine fish go furthest. You have ${fmtN((state.army || {}).rations || 0)} rations.</p>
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
  return `Power ${fmtN(c.power)}${g ? ` · 🌾 ${fmtN(g)} waiting` : ''}`;
}
const armyTileDot = () => { if (!state.army) return false; const c = armyCalc(); return !!(c.perHour && armyGrainNow() >= c.grainCap); };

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
      <div class="war-foe-txt"><b>${esc(t.name)}</b><small>Level ${t.lvl} · army ${esc(t.band)}</small>${t.why ? `<small class="fr-why">${esc(t.why)}</small>` : ''}</div>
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
