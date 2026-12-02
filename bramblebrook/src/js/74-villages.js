/* ---------- villages: neighbours give to buildings, elders pick the priority, everyone gets the perks ----------
   The server keeps the rules (one village each, member caps, who may spend, buildings no taller than the
   hall). The game keeps a copy of the village's building levels so the perks work offline too. */
const VIL_PERKS = 'bramblebrook-village-perks';
const CRESTS = ['🌾', '🍎', '🐝', '🦊', '🌙', '🍄', '🐟', '⛏️', '🌻', '🦉', '🌲', '🔔'];
const vil = { data: null, members: [], board: [], profiles: {}, defs: [], list: null, at: 0, loading: false, err: '', draft: '', perks: null, timer: 0 };
try { vil.perks = JSON.parse(localStorage.getItem(VIL_PERKS) || 'null'); } catch (e) { vil.perks = null; }

/* Perks for the player's village: the sum of per-level amounts for buildings with this effect. */
function villageFx(effect) {
  const c = state && state.vperks;
  if (!c || !c.levels) return 0;
  let v = 0;
  for (const [id, lv] of Object.entries(c.levels)) { const d = c.defs && c.defs[id]; if (d && d.effect === effect) v += d.per_level * lv; }
  return v;
}
function keepPerks() {
  const levels = {};
  if (vil.data) for (const b of vil.data.buildings || []) levels[b.building] = b.level;
  const defs = {};
  for (const d of vil.defs) defs[d.id] = { effect: d.effect, per_level: +d.per_level };
  vil.perks = vil.data ? { levels, defs, name: vil.data.name } : null;
  try { if (vil.perks) localStorage.setItem(VIL_PERKS, JSON.stringify(vil.perks)); else localStorage.removeItem(VIL_PERKS); } catch (e) { /* storage blocked */ }
  if (state && canonical(state.vperks || null) !== canonical(vil.perks)) doMove('vperks', { p: vil.perks });
}

async function rpc(fn, body) {
  if (viaLink()) {   // inside Claude: the same call, through the player's connector
    const r = await linkCall('village_action', { action: fn, args: body || {} });
    if (!r || r.ok === false) throw new Error((r && r.error) || 'The village did not answer.');
    return r.result;
  }
  return onlineApi('/rest/v1/rpc/' + fn, { method: 'POST', auth: true, body: body || {} });
}
async function loadVillage() {
  if (!socialOn() || vil.loading) return;
  vil.loading = true;
  try {
    if (viaLink()) {
      const r = (await linkCall('village')) || {};
      vil.defs = r.defs || vil.defs;
      if (!r.mine) { vil.data = null; vil.members = []; vil.board = []; vil.raid = null; vil.list = r.list || []; }
      else {
        vil.data = Object.assign({}, r.village, { buildings: r.buildings || [], role: r.mine.role, rank: r.mine.rank || (r.mine.role === 'elder' ? 'elder' : 'member') });
        vil.members = r.members || []; vil.board = r.board || [];
        vil.profiles = {};
        for (const p of r.profiles || []) vil.profiles[p.id] = p;
        takeRaid(r.raid);
      }
      vil.err = ''; vil.at = Date.now(); keepPerks(); vil.loading = false;
      return;
    }
    if (!vil.defs.length) vil.defs = await onlineApi('/rest/v1/village_building_defs?select=*&order=sort', { auth: true });
    const mine = await onlineApi(`/rest/v1/village_members?user_id=eq.${online.user}&select=village_id,role,rank`, { auth: true });
    if (!mine.length) {
      vil.data = null; vil.members = []; vil.board = []; vil.raid = null;
      vil.list = await rpc('list_villages');
    } else {
      const id = mine[0].village_id;
      const [v, buildings, members, board] = await Promise.all([
        onlineApi(`/rest/v1/villages?id=eq.${id}&select=*`, { auth: true }),
        onlineApi(`/rest/v1/village_buildings?village_id=eq.${id}&select=building,level,progress`, { auth: true }),
        onlineApi(`/rest/v1/village_members?village_id=eq.${id}&select=user_id,role,rank,contributed,joined_at&order=contributed.desc`, { auth: true }),
        onlineApi(`/rest/v1/village_log?village_id=eq.${id}&select=id,user_id,kind,body,amount,created_at&order=created_at.desc&limit=40`, { auth: true }),
      ]);
      vil.data = Object.assign({}, v[0], { buildings, role: mine[0].role, rank: rankOf(mine[0]) });
      vil.members = members; vil.board = board;
      const ids = [...new Set(members.map(m => m.user_id).concat(board.map(b => b.user_id)).filter(Boolean))];
      const ps = ids.length ? await rpc('get_profiles', { p_ids: ids }) : [];
      vil.profiles = {};
      for (const p of ps) vil.profiles[p.id] = p;
      try { takeRaid(await rpc('raid_status')); } catch (e) { /* the boss shows next time */ }
    }
    vil.err = ''; vil.at = Date.now();
    keepPerks();
  } catch (e) { vil.err = navigator.onLine === false ? 'Offline. The village will show when you are back.' : String(e.message || e); }
  vil.loading = false;
}
const villageOpenNow = () => state && state.tab === 'town' && sub('town') === 'village' && !sheetOpen();
async function refreshVillage(full) {
  // one load at a time: drawing the village while one is on its way must not start another (that looped forever,
  // and froze the page, right after raising a building)
  if (vil.loading) return;
  await loadVillage();
  if (!villageOpenNow()) return;
  const typing = document.activeElement && document.activeElement.id === 'vil-say';
  if (full || !typing) renderView();
  else { const b = $('#vil-board'); if (b) b.innerHTML = boardHTML(); }
}
/* While the village screen is open, check for news every 20 seconds. */
setInterval(() => { if (villageOpenNow() && socialOn() && Date.now() - vil.at > 18000) refreshVillage(false); }, 5000);

const whoName = id => { const p = vil.profiles[id]; return p ? ((p.public && p.public.name) || p.username) : 'A neighbour'; };
const buildingCost = (d, lv) => Math.round(d.base_cost * Math.pow(d.growth, lv));
// what a level costs: the elder's priority building is 10% off (village_direct_build.sql agrees)
const PRIORITY_OFF = 0.1;
const vilPrice = (d, lv, priority) => { const c = buildingCost(d, lv); return priority && priority === d.id ? Math.round(c * (1 - PRIORITY_OFF)) : c; };
/* No treasury (Max): everyone gives straight to a building. What's been given fills toward its next level, and a gift
   that fills it carries on toward the levels after, as far as the Town Hall and the last level allow
   (supabase/village_give_buildings.sql works it out the same way, and hands back anything a building can't take). */
const vilProg = id => { const r = ((vil.data && vil.data.buildings) || []).find(x => x.building === id); return Math.max(0, +(r && r.progress) || 0); };
const vilTop = (d, levels) => Math.min(d.max_level, d.id === 'hall' ? Infinity : (levels.hall || 0));   // as high as it may go now
function vilFill(d, levels, prog, n, priority) {   // giving n coins: the level it reaches, what's left toward the next, what it can't take
  let lv = levels[d.id] || 0, pr = prog, left = Math.max(0, Math.floor(n)), up = 0;
  const top = vilTop(d, levels);
  while (lv < top) {
    const cost = vilPrice(d, lv, priority);
    if (pr + left < cost) { pr += left; left = 0; break; }
    left -= cost - pr; pr = 0; lv++; up++;
  }
  return { lv, pr, left, up };
}
// a battle gear drop on the board ('found', gear:<item>|<boss>, supabase/boss_share_mail.sql): "got the X from the boss"
function gearNote(e) {
  const m = e && e.kind === 'found' && /^gear:([a-z0-9_]+)\|(.*)$/i.exec(e.body || '');
  if (!m) return '';
  return `got the <b>${esc(I.items[m[1]] ? itemName(m[1]) : 'battle gear')}</b> from ${esc(m[2])}`;
}
function boardHTML() {
  if (!vil.board.length) return '<p class="sub">Nothing on the board yet. Say hello.</p>';
  return vil.board.filter(e => !(e.kind === 'chat' && isBlocked(e.user_id))).map(e => {
    const who = e.user_id ? `<button class="linkish who" data-act="online-profile" data-id="${esc(e.user_id)}">${esc(whoName(e.user_id))}</button>` : `<b>${esc(whoName(e.user_id))}</b>`;
    const what = e.kind === 'chat' ? `${who}: ${esc(e.body)}` : e.kind === 'donate' ? `${who} gave ${fmtN(e.amount)} coins to ${!e.body || e.body === 'gave coins' ? 'the village' : /^the /.test(e.body) ? esc(e.body) : `the ${esc(e.body)}`}`
      : e.kind === 'build' ? `${who} raised the ${esc(e.body)}${e.amount ? ` (${fmtN(e.amount)} coins)` : ''}`
      : gearNote(e) ? `🎁 ${who} ${gearNote(e)}` : `${who} ${esc(e.body)}`;
    return `<div class="vil-post${e.kind === 'chat' ? '' : ' note'}"><span>${what}</span><small>${agoText(new Date(e.created_at).getTime())}</small>${e.kind === 'chat' ? msgMenuHTML('village', e.id, e.user_id, whoName(e.user_id)) : ''}</div>`;
  }).join('');
}

function viewVillage() {
  if (inClaude() && !socialOn()) return `<div class="card"><h2>Villages</h2><p class="sub">Team up with other players: raise buildings together, and every neighbour gets the perks.</p><p class="sub">${onl.link === '' || onl.link === undefined ? 'Connecting to your account…' : 'Villages are online. Link this game to your account first: Bag › Settings › Online.'}</p></div>`;
  if (!online) return signInCard('🏰', 'Join a village', ['🏗️ Build together', '✨ Shared perks', '🐉 Fight bosses']);
  if (!vil.at && !vil.err) { if (!vil.loading) setTimeout(() => refreshVillage(true), 0); return '<div class="card"><p class="sub">Walking to the village…</p></div>'; }
  if (Date.now() - vil.at > 4000 && !vil.loading) setTimeout(() => refreshVillage(false), 0);   // coming back to the screen: catch up at once
  if (vil.err && !vil.data && !vil.list) return `<div class="card"><p class="sub" style="color:var(--berry)">${esc(vil.err)}</p><div class="row"><button class="btn small ghost" data-act="vil-refresh">Try again</button></div></div>`;
  return vil.data ? villageHome() : villageFinder();
}
function villageFinder() {
  const list = (vil.list || []).map(v => `<div class="card vil-card"><div class="row between"><b>${esc(v.crest)} ${esc(v.name)}</b><span class="chip plain">${v.members}/${v.cap}</span></div>
      ${v.motto ? `<p class="sub">“${esc(v.motto)}”</p>` : ''}<p class="sub">Town Hall level ${v.hall}</p>
      <div class="row"><button class="btn small" data-act="vil-join" data-id="${esc(v.id)}" ${v.open && v.members < v.cap ? '' : 'disabled'}>${!v.open ? 'Closed' : v.members >= v.cap ? 'Full' : 'Move in'}</button></div></div>`).join('');
  return `<div class="card"><h2>Find a village</h2><div class="perk-tags start"><span>🏗️ Build together</span><span>✨ Shared perks</span></div>
      <div class="row"><button class="btn small" data-act="vil-found">Found a village · 500c</button>${rankingsButton('village', 'Village rankings')}</div></div>
    ${list || '<div class="card"><p class="sub">No villages yet. Found the first one.</p></div>'}`;
}
/* ranks (Jarldoms' hird roles): elders do everything, captains declare wars, challenge bosses and keep order,
   wardens challenge bosses (supabase/village_ranks.sql) */
const RANKS = { elder: { n: 'Elder', lv: 4, can: 'you pick the priority building, lead wars, challenge bosses and set everyone\'s rank' },
  captain: { n: 'Captain', lv: 3, can: 'you declare wars, challenge bosses, make members wardens and send away anyone below you' },
  warden: { n: 'Warden', lv: 2, can: 'you challenge bosses for the village to fight' }, member: { n: 'Member', lv: 1, can: 'you fight, give and chat' } };
const rankOf = m => (m && (m.rank || (m.role === 'elder' ? 'elder' : 'member'))) || 'member';
const rankLv = r => (RANKS[r] || RANKS.member).lv;
const myRank = () => rankOf(vil.data);
const canSummon = () => !!vil.data && rankLv(myRank()) >= 2;
const canDeclare = () => !!vil.data && rankLv(myRank()) >= 3;
// someone I may move up or down or send away
const canManage = m => m.user_id !== online.user && rankLv(myRank()) >= 3 && rankLv(rankOf(m)) < rankLv(myRank());
function rankSheet(uid) {
  const m = vil.members.find(x => x.user_id === uid); if (!m || !canManage(m)) return;
  const p = vil.profiles[uid] || { username: '…', public: {} }, name = (p.public && p.public.name) || p.username, cur = rankOf(m), mine = myRank();
  const options = ['elder', 'captain', 'warden', 'member'].filter(r => r !== cur && (mine === 'elder' || rankLv(r) < rankLv(mine)));
  openSheet(`<h2>${esc(name)}</h2><p class="sub">${esc(RANKS[cur].n)} · ${fmtN(m.contributed)} coins given</p>
    ${options.map(r => `<button class="store-item rank-pick" data-act="vil-setrank" data-id="${esc(uid)}" data-r="${r}"><div class="what"><b>Make them ${r === 'member' ? 'a member' : `${r === 'elder' ? 'an' : 'a'} ${RANKS[r].n.toLowerCase()}`}</b><small>${esc(RANKS[r].can.replace(/^you /, 'They '))}</small></div></button>`).join('')}
    ${mine === 'elder' ? `<button class="store-item rank-pick" data-act="vil-handover" data-id="${esc(uid)}"><div class="what"><b>Hand them the village</b><small>They become an elder and you step down to captain.</small></div></button>` : ''}
    <div class="sheet-btns"><button class="btn small ghost danger" data-act="vil-remove" data-id="${esc(uid)}">Send them away</button><button class="btn small ghost" data-act="sheet-close">Close</button></div>`);
}
/* The village as a place (tools/compose_village.py): its ground, and each building on its own spot, drawn for its level
   (humble, grown, then grand; an empty plot before it's built). Tap one to see what it does and raise it. */
const VART = () => (C.core && C.core.villageArt) || null;
const vilStage = (d, lv) => (lv < 1 ? -1 : Math.min(2, Math.floor(3 * (lv - 1) / d.max_level)));
function vilBldArt(d, lv, cls = 'vb-art') {
  const A = VART(); if (!A || !A.cells[d.id]) return '';
  const st = vilStage(d, lv);
  return `<span class="${cls}" style="--i:${st < 0 ? A.plot : A.cells[d.id][st]};--n:${A.n}" aria-hidden="true"></span>`;
}
const vilLevels = () => { const l = {}; for (const b of (vil.data && vil.data.buildings) || []) l[b.building] = b.level; return l; };
const vilEffect = (d, lv) => (d.effect === 'members' ? `${10 + 2 * lv} neighbours` : d.effect === 'insp' ? `+${Math.floor(d.per_level * lv)} Inspiration` : `+${Math.round(d.per_level * lv)}%`);
function vilBldState(d, levels) {
  const v = vil.data, lv = levels[d.id] || 0, hall = levels.hall || 0, cost = buildingCost(d, lv), price = vilPrice(d, lv, v.priority);
  const maxed = lv >= d.max_level, blocked = d.id !== 'hall' && lv >= hall, prog = maxed ? 0 : Math.min(vilProg(d.id), price);
  const need = Math.max(0, price - prog);
  const yourself = !maxed && !blocked && state.coins >= need;   // you could finish this level yourself
  return { lv, cost, price, prog, need, maxed, blocked, prio: v.priority === d.id, yourself, can: yourself };
}
const vilBar = b => (b.price > 0 ? Math.max(0, Math.min(1, b.prog / b.price)) : 0);
/* Layers, back to front: the village itself (ground, lamp light, buildings), drifting fog, fireflies, and dark tree tops
   close in front. Scrolling moves the trees more than the village, so it sits back in depth (vilParallax). */
function villageScene(banner = '') {
  const A = VART(); if (!A) return '';
  const levels = vilLevels();
  const blds = vil.defs.map(d => {
    const s = A.slots[d.id]; if (!s) return '';
    const b = vilBldState(d, levels);
    return `<button class="vil-bld${b.lv ? '' : ' empty'}${b.can ? ' can' : ''}${b.prio ? ' prio' : ''}${vil.justBuilt === d.id ? ' just' : ''}" style="--x:${s[0]};--y:${s[1]};--w:${s[2]};--h:${s[3]};--d:${((s[1] + s[3]) / A.rows).toFixed(2)}" data-act="vil-bld" data-id="${esc(d.id)}" aria-label="${esc(d.n)}, level ${b.lv}${b.prio ? ', the priority' : ''}">${vilBldArt(d, b.lv)}${b.prio ? `<i class="vb-ptag" aria-hidden="true">🚩 −${Math.round(PRIORITY_OFF * 100)}%</i>` : ''}<span class="vb-lv${b.maxed ? ' max' : ''}">${b.maxed ? '★' : b.lv}</span>${b.prog > 0 && !b.maxed ? `<i class="vb-bar" style="--p:${vilBar(b).toFixed(3)}" aria-hidden="true"></i>` : ''}${b.can ? '<i class="vb-up" aria-hidden="true">▲</i>' : ''}</button>`;
  }).join('');
  const lights = (A.lights || []).map(([x, y], i) => `<i class="vs-light" style="--x:${x};--y:${y};--fl:${(2.2 + (i * 0.7) % 1.6).toFixed(1)}s"></i>`).join('');
  const motes = Array.from({ length: 16 }, (_, i) => `<i class="vs-mote" style="--mx:${(i * 37 + 11) % 96};--my:${(i * 53 + 17) % 90};--md:${7 + (i * 5) % 8}s;--ml:-${(i * 1.7) % 9}s"></i>`).join('');
  if (!ENGINE) setTimeout(startVilWalkers, 0);
  return `<div class="vil-place"><div class="vil-scene${banner ? ' with-bar' : ''}" style="--cols:${A.cols};--rows:${A.rows}"><div class="vs-world"><div class="vs-ground"></div>${lights}${blds}<div class="vs-walkers" id="vs-walkers"></div></div>
    <div class="vs-fog"></div><div class="vs-fog two"></div>${motes}<div class="vs-canopy"></div></div>${banner}</div>`;
}
/* People in the village: you, your neighbours in their own looks, and a couple of villagers walk its lanes (a little map
   of where the paths meet, in tiles, from tools/compose_village.py's ground), stop a while, and walk on. Tap a neighbour
   for their profile. Only the page draws them. */
const VIL_NODES = { hall: [8, 5.15], pNW: [6.6, 5.7], pNE: [9.4, 5.7], pW: [6.5, 7.4], pE: [9.5, 7.4], pSW: [6.6, 9.1], pSE: [9.4, 9.1], pS: [8, 9.4],
  gC: [3.1, 5.3], gran: [3.1, 4.4], mC: [13, 5.3], mark: [13, 4.4], smith: [4.2, 7.3], comm: [12.4, 7.3], lS: [8, 11.2], dock: [4.9, 11.2], shrine: [11.3, 11.2], exit: [8, 12.7] };
const VIL_EDGES = [['hall', 'pNW'], ['hall', 'pNE'], ['pNW', 'pNE'], ['pNW', 'pW'], ['pW', 'pSW'], ['pNE', 'pE'], ['pE', 'pSE'], ['pSW', 'pS'], ['pS', 'pSE'],
  ['pNW', 'gC'], ['gC', 'gran'], ['pNE', 'mC'], ['mC', 'mark'], ['pW', 'smith'], ['pE', 'comm'], ['pS', 'lS'], ['lS', 'dock'], ['lS', 'shrine'], ['lS', 'exit']];
const vilNext = n => VIL_EDGES.filter(e => e.includes(n)).map(e => (e[0] === n ? e[1] : e[0]));
const vilWalk = { walkers: [], tick: 0 };
function startVilWalkers() {
  const box = document.getElementById('vs-walkers'), A = VART(), P = I.people || {};
  if (!box || !A) return;
  clearInterval(vilWalk.tick); vilWalk.walkers.forEach(w => clearTimeout(w.t)); vilWalk.walkers = [];
  const who = [];
  if (state.face && P['face:' + state.face]) who.push({ base: 'face:' + state.face, stand: 'face:' + state.face, name: state.name || 'You' });
  for (const m of vil.members || []) {
    if (m.user_id === (online && online.user) || who.length >= 6) continue;
    const p = vil.profiles[m.user_id], f = p && p.public && p.public.face;
    if (f && P['face:' + f]) who.push({ base: 'face:' + f, stand: 'face:' + f, name: (p.public.name || p.username || 'A neighbour'), uid: m.user_id });
  }
  for (const id of ['hazel', 'tobin', 'oakley']) if (who.length < 8 && P['walkn:' + id]) who.push({ base: id, stand: 'folk:' + id, name: (I.vil[id] || {}).short || (I.vil[id] || {}).n || id });
  const keys = Object.keys(VIL_NODES), still = reducedMotion();
  const S = Math.round(box.getBoundingClientRect().width / A.cols * 1.7);
  who.forEach((w, i) => {
    w.at = keys[(i * 7 + 3) % keys.length]; w.frame = 0; w.n = P['walkn:' + w.base] || 0;
    w.el = document.createElement(w.uid ? 'button' : 'span');
    w.el.className = 'vw'; w.el.title = w.name; w.el.setAttribute('aria-label', w.name);
    if (w.uid) { w.el.dataset.act = 'online-profile'; w.el.dataset.id = w.uid; }
    w.el.innerHTML = `<i class="pp" style="--s:${S}px"></i>`;
    w.img = w.el.firstChild;
    place(w, false); show(w, w.stand);
    box.appendChild(w.el); vilWalk.walkers.push(w);
    if (!still) w.t = setTimeout(() => go(w), 800 + i * 900);
  });
  function place(w, moving, secs = 0) {
    const [x, y] = VIL_NODES[w.at];
    w.el.style.transition = moving ? `left ${secs}s linear, top ${secs}s linear` : 'none';
    w.el.style.left = (x / A.cols * 100) + '%'; w.el.style.top = (y / A.rows * 100) + '%';
  }
  function show(w, key) { const k = P[key]; if (k) { w.img.className = 'pp' + (k[0] ? ' pw' : ''); w.img.style.setProperty('--c', k[1]); w.img.style.setProperty('--r', k[2]); } }
  function go(w) {
    if (!document.body.contains(w.el)) return;
    const opts = vilNext(w.at), back = w.from;
    const to = (opts.length > 1 ? opts.filter(o => o !== back) : opts)[Math.floor(Math.random() * Math.max(1, opts.length - (opts.length > 1 ? 1 : 0)))] || opts[0];
    const [x0] = VIL_NODES[w.at], [x1, y1] = VIL_NODES[to], [, y0] = VIL_NODES[w.at];
    const secs = Math.hypot(x1 - x0, y1 - y0) * 0.95;
    w.img.style.transform = x1 < x0 - 0.05 ? 'scaleX(-1)' : '';
    w.from = w.at; w.at = to; w.walking = w.n > 0;
    place(w, true, secs);
    w.t = setTimeout(() => { w.walking = false; w.img.style.transform = ''; show(w, w.stand); w.t = setTimeout(() => go(w), 1500 + Math.random() * 3500); }, secs * 1000);
  }
  // one clock steps every walker's feet; it stops itself when the village is gone
  vilWalk.tick = setInterval(() => {
    if (!document.getElementById('vs-walkers')) { clearInterval(vilWalk.tick); vilWalk.walkers.forEach(w => clearTimeout(w.t)); vilWalk.walkers = []; return; }
    for (const w of vilWalk.walkers) if (w.walking) { w.frame = (w.frame + 1) % w.n; show(w, `walk:${w.base}:${w.frame}`); }
  }, 120);
}
// the trees in front move a little more than the village as the page scrolls past it
function vilParallax() {
  const s = document.querySelector('.vil-scene'); if (!s) return;
  const r = s.getBoundingClientRect(), k = (r.top + r.height / 2 - innerHeight / 2) / innerHeight;
  s.style.setProperty('--par', Math.max(-1, Math.min(1, k)).toFixed(3));
}
if (!ENGINE) addEventListener('scroll', vilParallax, { passive: true });
function vilBldSheet(id) {
  const d = vil.defs.find(x => x.id === id); if (!d || !vil.data) return;
  const b = vilBldState(d, vilLevels()), elder = vil.data.role === 'elder';
  const prioBtn = !elder ? '' : b.prio ? `<button class="btn small ghost" data-act="vil-prio" data-id="">🚩 Priority · clear it</button>` : `<button class="btn small ghost" data-act="vil-prio" data-id="${esc(d.id)}">🚩 Make it the priority</button>`;
  const most = giveMost(b), steps = Math.ceil(most / GIVE_STEP);
  if (vil.giveFor !== id || !(vil.give >= 0) || vil.give > most) { vil.giveFor = id; vil.give = most >= b.need ? most : 0; }   // ready to finish it, if you can
  const giving = b.maxed || b.blocked ? '' : `
    <div class="vb-prog" id="give-bar"><i style="--p:${vilBar(b).toFixed(3)}"></i><b class="vb-add"></b><span></span></div>
    ${steps ? `<input type="range" class="give-sl" id="give-sl" min="0" max="${steps}" step="1" value="${Math.ceil(vil.give / GIVE_STEP)}" aria-label="Coins to give">
    <div class="give-ends"><span>0</span><span>${fmtShort(most)}${most >= b.need ? ` · ${b.lv ? '▲' : '🔨'}` : ''}</span></div>` : '<p class="sub">You have no coins to give.</p>'}
    <div class="vb-buy"><button class="gbtn gold" id="give-go" data-act="vil-give-go" data-id="${esc(d.id)}"></button></div>`;
  openSheet(`<div class="vb-sheet-head">${vilBldArt(d, b.lv, 'vb-art big')}<div><h2>${esc(d.n)}</h2><p class="muted">${b.lv ? `Level ${b.lv} of ${d.max_level}` : 'Not built yet'}</p></div></div>
    <p class="sub">${esc(d.blurb)}</p>
    <div class="rw-row"><span class="tip-tag">Now <b>${esc(vilEffect(d, b.lv))}</b></span>${b.maxed ? '<span class="tip-tag">★ Fully built</span>' : `<span class="tip-tag">Next <b>${esc(vilEffect(d, b.lv + 1))}</b></span>`}</div>
    ${b.prio ? `<div class="rw-row"><span class="tip-tag gold">🚩 The village's priority · ${Math.round(PRIORITY_OFF * 100)}% off</span></div>` : ''}
    ${b.maxed ? '' : b.blocked ? '<p class="sub">Raise the Town Hall first: nothing stands taller than the hall.</p>' : ''}
    ${giving}
    <div class="sheet-btns"><button class="btn small ghost" data-act="sheet-close">Close</button>${b.maxed ? '' : prioBtn}</div>`);
  giveDraw();
}

/* Giving to a building (Max: "a draggable slide in increments of 100 all the way to the next level up"): the slider
   moves 100 coins a notch, and its last notch is exactly what finishes the level (or all your coins, if that's less).
   The bar fills as you drag, so you see what your gift does before you give it. */
const GIVE_STEP = 100;
const giveCoins = () => Math.max(0, Math.floor(state.coins));
const giveMost = b => Math.max(0, Math.min(giveCoins(), b.need));
function giveAmount() {   // what you're about to give: the slider's, never past what finishes the level
  const go = $('#give-go'), d = go && vil.defs.find(x => x.id === go.dataset.id);
  if (!d) return 0;
  return Math.max(0, Math.min(Math.floor(vil.give || 0), giveMost(vilBldState(d, vilLevels()))));
}
function giveDraw(from) {   // keep the slider, bar and button in step, without redrawing the sheet (the thumb keeps hold)
  const go = $('#give-go'); if (!go || !vil.data) return;
  const d = vil.defs.find(x => x.id === go.dataset.id); if (!d) return;
  const b = vilBldState(d, vilLevels()), most = giveMost(b), sl = $('#give-sl');
  if (from === 'sl' && sl) vil.give = Math.min(+sl.value * GIVE_STEP, most);
  const n = giveAmount(), done = n > 0 && n >= b.need;
  if (sl && from !== 'sl') sl.value = String(Math.ceil(n / GIVE_STEP));
  go.disabled = !(n > 0);
  go.innerHTML = !(n > 0) ? 'Slide to give' : done ? `${b.lv ? '▲ Finish it' : '🔨 Build it'} · <span class="coin"></span> ${fmtShort(n)}` : `Give · <span class="coin"></span> ${fmtShort(n)}`;
  const bar = $('#give-bar');
  if (bar) {
    const p0 = vilBar(b), p1 = b.price > 0 ? Math.min(1, (b.prog + n) / b.price) : 0;
    bar.style.setProperty('--p0', p0.toFixed(4)); bar.style.setProperty('--p1', p1.toFixed(4));
    bar.classList.toggle('full', done);
    bar.querySelector('span').innerHTML = `<span class="coin"></span> ${fmtShort(b.prog + n)} / ${fmtShort(b.price)}`;
  }
}
document.addEventListener('input', e => { if (e.target && e.target.id === 'give-sl') giveDraw('sl'); });

/* The gift is a move ('vgive'): it shows at once, the server takes the coins out of the farm it keeps and fills the
   building on the next save, and anything someone else's gift got to first comes back to you as a reward. */
async function vilGive(id) {
  const d = vil.defs.find(x => x.id === id); if (!d || !vil.data || !socialOn()) return;
  const levels = vilLevels(), b = vilBldState(d, levels), n = giveAmount();
  if (!(n > 0) || n > state.coins || b.maxed || b.blocked) return;
  doMove('vgive', { b: id, c: n }); commit();
  const f = vilFill(d, levels, b.prog, n, vil.data.priority);
  let row = vil.data.buildings.find(x => x.building === id);
  if (!row) { row = { building: id, level: 0, progress: 0 }; vil.data.buildings.push(row); }
  row.level = f.lv; row.progress = f.pr;
  vil.give = 0;
  if (f.up) {
    play('level'); vil.justBuilt = id; setTimeout(() => { if (vil.justBuilt === id) vil.justBuilt = ''; }, 2500);
    toast(f.up > 1 ? `${d.n} rose ${f.up} levels, to ${f.lv}!` : `${d.n} raised to level ${f.lv}!`, 'lvl');
  } else { play('coins'); toast(`Gave ${fmtShort(n)} to the ${d.n}`); }
  renderView(); if (sheetOpen()) vilBldSheet(id);
  clearTimeout(onl.timer);
  await pushCloud();
  await refreshVillage(true); if (sheetOpen() && vil.giveFor === id && $('#give-go')) vilBldSheet(id);
}

function villageHome() {
  const v = vil.data;
  const levels = {};
  for (const b of v.buildings) levels[b.building] = b.level;
  const hall = levels.hall || 0, cap = 10 + 2 * hall;
  const buildings = VART() ? '' : vil.defs.map(d => {
    const b = vilBldState(d, levels);
    return `<div class="card vil-building"><div class="row between"><b>${esc(d.n)}</b><span class="chip plain">Level ${b.lv}/${d.max_level}</span></div>
      <p class="sub">${esc(d.blurb)}</p><p class="sub">Now: <b>${esc(vilEffect(d, b.lv))}</b></p>
      ${b.maxed ? '<p class="sub">Fully built.</p>' : b.blocked ? '<p class="sub">Raise the Town Hall first.</p>'
        : `<div class="vb-prog"><i style="--p:${vilBar(b).toFixed(3)}"></i><span><span class="coin"></span> ${fmtShort(b.prog)} / ${fmtShort(b.price)}</span></div><div class="row"><button class="btn small" data-act="vil-bld" data-id="${esc(d.id)}"><span class="coin"></span> Give</button></div>`}</div>`;
  }).join('');
  const members = vil.members.map(m => {
    const p = vil.profiles[m.user_id] || { username: '…', public: {} };
    const r = rankOf(m);
    return `<div class="vil-member-row"><button class="vil-member" data-act="online-profile" data-id="${esc(m.user_id)}">${profilePic(p.public && p.public.face, 36)}
      <span class="vm-name"><b>${esc((p.public && p.public.name) || p.username)}</b><small>${r !== 'member' ? `<span class="rank-chip r-${r}">${RANKS[r].n}</span> ` : ''}${fmtN(m.contributed)} coins given</small></span>${statusLine(p)}</button>
      ${canManage(m) ? `<button class="btn small ghost" data-act="vil-rank" data-id="${esc(m.user_id)}" aria-label="Rank">⋯</button>` : ''}</div>`;
  }).join('');
  if (VART()) {   // the village as a place: the scene first, its name on it, then what you can do
    const banner = `<div class="vs-banner"><b>${esc(v.crest)} ${esc(v.name)}</b><span class="vs-chips"><span class="vs-chip">👥 ${vil.members.length}/${cap}</span>${(() => { const p = v.priority && vil.defs.find(x => x.id === v.priority); return p ? `<span class="vs-chip gold">🚩 ${esc(p.n)}</span>` : ''; })()}</span></div>`;
    setTimeout(vilParallax, 0);
    return `${villageScene(banner)}
    <div class="row vil-give-row"><span class="muted vil-hint">Tap a building to give to it</span>${rankingsButton('village', 'Rankings')}</div>
    ${bossCardHTML()}
    <div class="label">Notice board</div>
    <div class="card"><form class="vil-say-form" id="vil-say-form"><input id="vil-say" maxlength="280" placeholder="Say something to the village" value="${esc(vil.draft)}"><button class="btn small" type="submit">Post</button></form>
      <div id="vil-board" class="vil-board">${boardHTML()}</div></div>
    <div class="label">Neighbours <span class="muted">· you're ${myRank() === 'member' ? 'a neighbour' : `${myRank() === 'elder' ? 'an' : 'a'} ${RANKS[myRank()].n.toLowerCase()}`}</span></div><div class="card vil-members">${members}</div>
    <div class="row"><button class="btn small ghost danger" data-act="vil-leave">Move out</button></div>`;
  }
  return `<div class="card vil-head" id="vil-head"><div class="row between"><h2>${esc(v.crest)} ${esc(v.name)}</h2><span class="chip plain">${vil.members.length}/${cap}</span></div>
      ${v.motto ? `<p class="sub">“${esc(v.motto)}”</p>` : ''}
      <p class="sub">You are ${myRank() === 'member' ? 'a neighbour' : `${myRank() === 'elder' ? 'an' : 'a'} ${RANKS[myRank()].n.toLowerCase()}`}: ${RANKS[myRank()].can}. Perks below apply to everyone who lives here.</p>
      <div class="row">${rankingsButton('village', 'Village rankings')}</div></div>
    ${bossCardHTML()}
    <div class="label">Notice board</div>
    <div class="card"><form class="vil-say-form" id="vil-say-form"><input id="vil-say" maxlength="280" placeholder="Say something to the village" value="${esc(vil.draft)}"><button class="btn small" type="submit">Post</button></form>
      <div id="vil-board" class="vil-board">${boardHTML()}</div></div>
    ${buildings ? `<div class="label">Buildings</div>${buildings}` : ''}
    <div class="label">Neighbours</div><div class="card vil-members">${members}</div>
    <div class="row"><button class="btn small ghost danger" data-act="vil-leave">Move out</button></div>`;
}

/* Founding: a name, a crest and a motto. */
function foundSheet(err) {
  openSheet(`<h2>Found a village</h2><p class="sub">It costs 500 coins. You become its first elder.</p>
    <form id="vil-found-form" class="online-form">
      <label class="label" for="vf-name">Name</label><input id="vf-name" maxlength="24" required placeholder="3 to 24 characters">
      <span class="label">Crest</span><div class="crest-pick">${CRESTS.map((c, i) => `<label><input type="radio" name="crest" value="${c}" ${i ? '' : 'checked'}><span>${c}</span></label>`).join('')}</div>
      <label class="label" for="vf-motto">Motto (optional)</label><input id="vf-motto" maxlength="80" placeholder="Many hands, light work">
      <p class="sub" id="vf-err" style="color:var(--berry)">${err ? esc(err) : ''}</p>
      <div class="sheet-btns"><button class="btn small ghost" type="button" data-act="sheet-close">Cancel</button><button class="btn small" type="submit" id="vf-go" ${state.coins >= 500 ? '' : 'disabled'}>Found it · 500c</button></div>
    </form>`);
  $('#vil-found-form').addEventListener('submit', async e => {
    e.preventDefault();
    const name = $('#vf-name').value, crest = ($('input[name="crest"]:checked') || {}).value || '🌾', motto = $('#vf-motto').value;
    const go = $('#vf-go');
    go.disabled = true;
    try { await rpc('create_village', { p_name: name, p_crest: crest, p_motto: motto }); doMove('pay', { c: 500, why: 'village' }); commit(); closeSheet(); toast(`${crest} ${name.trim()} is founded`); await refreshVillage(true); }
    catch (err2) { $('#vf-err').textContent = String(err2.message || err2); go.disabled = false; }
  });
  setTimeout(() => { const i = $('#vf-name'); if (i) i.focus(); }, 60);
}
async function villageAct(act, el) {
  try {
    if (act === 'vil-prio') { const p = el.dataset.id || null; await rpc('set_village_priority', { p_building: p }); toast(p ? 'The priority is set: 10% off to raise it' : 'No priority now'); }
    if (act === 'vil-join') { await rpc('join_village', { p_village: el.dataset.id }); toast('Welcome to the village'); }
    if (act === 'vil-setrank') { await rpc('set_village_rank', { p_user: el.dataset.id, p_rank: el.dataset.r }); closeSheet(); toast(`They're ${el.dataset.r === 'member' ? 'a member' : `${el.dataset.r === 'elder' ? 'an' : 'a'} ${el.dataset.r}`} now`); }
    if (act === 'vil-handover') { if (!confirm('Hand over the village? You become a captain.')) return; await rpc('hand_over_village', { p_user: el.dataset.id }); closeSheet(); toast('You handed over the village'); }
    if (act === 'vil-remove') { if (!confirm('Send them away from the village?')) return; await rpc('remove_village_member', { p_user: el.dataset.id }); closeSheet(); toast('Sent away'); }
    if (act === 'vil-leave') {
      if (!confirm('Move out of the village? Its perks stop for you.')) return;
      await rpc('leave_village'); toast('You moved out');
    }
  } catch (e) { toast(String(e.message || e)); }
  await refreshVillage(true);
  if (act === 'vil-prio' && sheetOpen()) vilBldSheet(vil.prioSheet);
}
document.addEventListener('submit', async e => {
  if (e.target.id !== 'vil-say-form') return;
  e.preventDefault();
  const i = $('#vil-say'), body = (i.value || '').trim();
  if (!body) return;
  i.disabled = true;
  try { await rpc('post_village_message', { p_body: body }); vil.draft = ''; i.value = ''; }
  catch (err) { toast(String(err.message || err)); }
  i.disabled = false;
  await refreshVillage(false);
  const again = $('#vil-say'); if (again) again.focus();
});
document.addEventListener('input', e => { if (e.target.id === 'vil-say') vil.draft = e.target.value; });
// the card an online-only page shows when you're not signed in: what it offers, and the two ways in
function signInCard(icon, title, tags) {
  return `<div class="card join-card"><span class="emo" style="--s:44px">${icon}</span><h2>${esc(title)}</h2><div class="perk-tags">${tags.map(t => `<span>${esc(t)}</span>`).join('')}</div><div class="row"><button class="btn small" data-act="online-open" data-id="signup">Create account</button><button class="btn small ghost" data-act="online-open" data-id="signin">Sign in</button></div></div>`;
}
