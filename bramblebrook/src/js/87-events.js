/* ---------- weekend events and the Blood Moon week (Jarldoms' Friday events) ----------
   Friday to Monday on the farm's calendar there is an event: four themes take turns week by week, each with an
   effect (double rations, double featured fights, dearer crops, quicker digging) and three missions counted only
   from the start of the weekend. Once a year, 25 to 31 October, the Blood Moon week replaces them all with
   everything at once and a title for seeing it through. The farm's day decides (dayKey), so the server agrees;
   the counters the missions read are all on the farm. Content: events.json. */
const EVC = () => C.events || null;
// the Friday that starts this weekend (a day number), or -1 outside one
function weekendStart(t = now()) {
  const E = EVC(); if (!E) return -1;
  const d = farmDayNo(t), wd = (d + 4) % 7;   // day 0 was a Thursday
  if (!E.days.includes(wd)) return -1;
  return d - ((wd - 5 + 7) % 7);
}
function bloodMoonOn(t = now()) { const E = EVC(); if (!E || !E.bloodMoon) return false; const [, m, dd] = dayKey(t).split('-').map(Number); return m === E.bloodMoon.month && dd >= E.bloodMoon.from && dd <= E.bloodMoon.to; }
// the event on now: {key, def, ends}
function currentEvent(t = now()) {
  const E = EVC(); if (!E) return null;
  if (bloodMoonOn(t)) { const B = E.bloodMoon, y = dayKey(t).slice(0, 4); return { key: `bm-${y}`, def: B, blood: true, ends: dayStart(t) + (B.to - +dayKey(t).slice(8, 10) + 1) * 86400000 }; }
  const f = weekendStart(t);
  if (f < 0) return null;
  const def = E.themes[Math.floor(f / 7) % E.themes.length];
  return { key: `wk-${f}`, def, blood: false, ends: dayStart(t) + (f + 4 - farmDayNo(t)) * 86400000 };
}
// whether you can work on a mission yet: the army's missions need the army, the fights need a class, digging needs the mine
const MISSION_NEEDS = { fed: 'army', trained: 'army', raised: 'army', fights: 'yard', hunts: 'yard', runes: 'class', digs: 'mine' };
const MISSION_WHY = { army: 'opens with your army', yard: 'opens with the inn\'s training yard', class: 'opens once you have a class', mine: 'opens with the mine' };
function missionOpen(m) {
  const need = MISSION_NEEDS[m.k];
  return !need || (need === 'army' ? featureOn('town:army') : need === 'yard' ? !!myClass() && featureOn('town:inn') : need === 'class' ? !!myClass() : unlocked('mine'));
}
// an event worth showing a new farmer: one with at least one mission they can do now
const eventJoinable = () => { const e = currentEvent(); return !!e && e.def.missions.some(missionOpen); };
const eventFx = k => { const e = currentEvent(); return e && featureOn('events') ? (e.def.fx[k] || 0) : 0; };
const eventOn = id => { const e = currentEvent(); return !!(e && featureOn('events') && (e.def.id === id || (e.blood && e.def.fx[id]))); };
// the counters missions read
function eventCounters() {
  const a = state.army || {}, s = state.stats || {};
  return { fed: a.fed || 0, trained: a.trained || 0, raised: a.raised || 0,
    fights: Object.values((state.combat && state.combat.wins) || {}).reduce((x, n) => x + (+n || 0), 0),
    hunts: (state.hunts && state.hunts.won) || 0, runes: state.got.boss_rune || 0,
    harvested: s.harvested || 0, cooked: s.cooked || 0, earned: s.earned || 0, explores: s.explores || 0, digs: s.digs || 0, crafted: s.crafted || 0 };
}
// at the first moment of an event, note where every counter stands (engineTick, on both sides)
function eventTick() {
  if (!EVC() || !featureOn('events')) return;
  const e = currentEvent();
  if (!e) return;
  if (!state.event || state.event.key !== e.key) state.event = { key: e.key, id: e.def.id, base: eventCounters(), got: [], all: false, score: 0 };
  state.event.score = eventScore(e);
}
// after every move, on both sides: the score follows the counters at once (a burst of moves played in one go
// would otherwise leave the phone's score a move behind the server's)
function eventSettle() {
  if (!state.event || !EVC() || !featureOn('events')) return;
  const e = currentEvent();
  if (e && e.key === state.event.key) state.event.score = eventScore(e);
}
// the leaderboard score: each mission counts its share of the target, up to five times over (supabase/event_board.sql)
function eventScore(e) {
  const now_ = eventCounters(), base = state.event.base || {};
  return Math.round(e.def.missions.reduce((s, m) => s + Math.min(5, Math.max(0, (now_[m.k] || 0) - (base[m.k] || 0)) / m.n) * 100, 0));
}
const eventMine = () => { const e = currentEvent(); return e && state.event && state.event.key === e.key ? e : null; };
function missionProgress(m) {
  const now_ = eventCounters(), base = (state.event && state.event.base) || {};
  return [Math.min(m.n, Math.max(0, (now_[m.k] || 0) - (base[m.k] || 0))), m.n];
}
const missionGive = (e, i) => (e.blood ? e.def.missionGive : EVC().missionGive[i] || EVC().missionGive[0]);
const allGive = e => (e.blood ? e.def.allGive : EVC().allGive);
function eventClaim(i) {
  const e = eventMine(); if (!e) return false;
  const m = e.def.missions[i];
  if (!m || state.event.got.includes(i)) return false;
  const [a, b] = missionProgress(m);
  if (a < b) return false;
  const g = missionGive(e, i);
  const got = applyGive({ coins: Math.round(g.coins * rewardScale()), items: g.items });
  state.event.got.push(i);
  toast(`${e.def.n}: ${m.t}. ${got.join(', ')}`, 'lvl', 4000);
  if (!state.event.all && state.event.got.length >= e.def.missions.length) {
    state.event.all = true;
    const G = allGive(e);
    const more = applyGive({ coins: Math.round(G.coins * rewardScale()), items: G.items });
    state.stats.events = (state.stats.events || 0) + 1;
    if (e.blood && e.def.title) {
      const r = roadRec(), tt = `${e.def.title} (${e.key.slice(3)})`;
      if (!r.titles.includes(tt)) { r.titles.push(tt); r.title = tt; }
      toast(`You saw the Blood Moon through. The title "${tt}" is yours. ${more.join(', ')}`, 'lvl', 6000);
    } else toast(`Every mission done: ${more.join(', ')}`, 'lvl', 4500);
  }
  return true;
}

/* the Home banner */
function eventBanner() {
  if (!featureOn('events')) return '';
  const e = currentEvent(); if (!e) return '';
  const mine = eventMine(), got = mine ? state.event.got : [];
  const rows = e.def.missions.map((m, i) => {
    const [a, b] = mine ? missionProgress(m) : [0, m.n], done = got.includes(i), ready = !done && a >= b, open = done || ready || a > 0 || missionOpen(m);
    return `<div class="ev-m${done ? ' done' : ''}${open ? '' : ' shut'}"><span>${done ? '✓' : open ? `${fmtN(a)}/${fmtN(b)}` : '🔒'}</span><b>${esc(m.t)}${open ? '' : `<small>${esc(MISSION_WHY[MISSION_NEEDS[m.k]])}</small>`}</b>${ready ? `<button class="btn small sun" data-act="event-claim" data-i="${i}">Claim</button>` : ''}</div>`;
  }).join('');
  return `<div class="ev-card${e.blood ? ' blood' : ''}"><div class="row between"><span class="label">${e.blood ? 'Once a year' : 'This weekend'} · ends in ${untilText(e.ends - now())}</span><span class="emo" style="--s:26px">${e.def.i}</span></div>
    <b class="ev-n">${esc(e.def.n)}</b><p class="sub">${esc(e.def.blurb)}</p>${rows}
    <small class="muted">Each mission pays coins and goods${e.blood ? `; all of them, the title "${esc(e.def.title)}"` : '; all three, a bonus'}.</small>${e.blood ? heraldHTML() : ''}${eventBoardLine()}</div>`;
}
const eventReady = () => { const e = eventMine(); return e ? e.def.missions.filter((m, i) => !state.event.got.includes(i) && missionProgress(m)[0] >= m.n).length : 0; };

/* the weekend's leaderboard: the server ranks every farm on this event by its score, and pays the top places in War
   Spoils and Blood Apples once the event is over (supabase/event_board.sql) */
const evb = { data: null, key: '', at: 0, loading: false };
async function loadEventBoard(force) {
  const e = eventMine();
  if (!e || !socialOn() || evb.loading || (!force && evb.key === e.key && Date.now() - evb.at < 60000)) return;
  evb.loading = true;
  try { evb.data = await rpc('event_board', { p_key: e.key }); } catch (x) { /* not there yet, or offline */ }
  evb.key = e.key; evb.at = Date.now();   // a failed look waits a minute like a good one
  evb.loading = false;
  if (state.tab === 'home') renderView();
}
function eventBoardLine() {
  if (!socialOn() || !eventMine()) return '';
  loadEventBoard();
  const B = evb.data, me = B && B.key === state.event.key ? B.mine : null;
  return `<div class="row between ev-board"><small class="muted">${me ? `You're ${ordinal(me.place)} of ${me.of} with ${fmtN(me.score)} points.` : 'Every bit of progress counts on the leaderboard.'}</small><button class="btn small ghost" data-act="event-board">Leaderboard</button></div>`;
}
function eventBoardSheet() {
  const B = evb.data, e = eventMine();
  if (!e) return;
  const rows = B && B.top ? B.top.map(t => `<li><span>${t.place}. ${esc(t.name)}${t.me ? ' (you)' : ''}</span><span>${fmtN(t.score)}</span></li>`).join('') : '';
  const prizes = B && B.prizes ? B.prizes.map(p => `${p.upto ? `top ${p.upto}` : 'everyone else who scores 100'}: ${fmtN(p.spoils)} War Spoils${p.apples ? ` + ${p.apples} 🍎` : ''}`).join(' · ') : '';
  const last = B && B.last ? `<p class="sub">Last time you placed ${ordinal(B.last.place)}: +${fmtN(B.last.spoils)} War Spoils${B.last.apples ? `, +${B.last.apples} 🍎` : ''}.</p>` : '';
  openSheet(`<h2>${esc(e.def.n)}: leaderboard</h2>
    <p class="sub">Each mission scores its share of the target, up to five times over, so going past it still counts. Prizes are paid when it ends.</p>
    ${rows ? `<ol class="raid-top-list">${rows}</ol>` : '<p class="sub">Nobody has scored yet. Be the first.</p>'}
    ${prizes ? `<p class="sub">${esc(prizes)}${e.blood ? ' (doubled for the Blood Moon)' : ''}.</p>` : ''}${last}
    <div class="sheet-btns"><button class="btn small ghost" data-act="sheet-close">Close</button></div>`);
}

/* ---------- the Herald of the Red Moon: the Blood Moon week's world boss (supabase/world_boss.sql) ----------
   Every player strikes the same health bar with village-boss courage. Each strike pays a few coins (a server grant);
   when the week ends, everyone who struck 5 times gets War Spoils and Blood Apples, and the top 10 become Moonbreakers. */
const wb = { data: null, at: 0, tried: 0, loading: false, busy: false };
async function loadHerald(force) {
  if (!socialOn() || wb.loading || (!force && Date.now() - wb.tried < 30000)) return;
  wb.loading = true;
  try { const r = await rpc('world_boss_status'); if (r) { wb.data = r; wb.at = Date.now(); } } catch (e) { /* offline, or not there yet */ }
  wb.tried = Date.now();   // a failed look waits like a good one: never ask again on every redraw
  wb.loading = false;
  if (state.tab === 'home') renderView();
}
async function strikeHerald() {
  if (wb.busy) return;
  wb.busy = true; renderView();
  try {
    const r = await rpc('world_boss_hit');
    wb.data = r; wb.at = Date.now();
    if (r.hit && r.hit.grant) { doMove('grant', { g: String(r.hit.grant), c: r.hit.coins || 0, xp: r.hit.xp || 0, why: 'worldboss' }); commit(); }
    if (r.hit) { play(r.hit.won ? 'feat' : 'crit'); toast(r.hit.won ? `The Herald falls! Your strike finished it: −${r.hit.dmg}.` : `−${r.hit.dmg} to the Herald · +${fmtN(r.hit.coins)} coins`, 'lvl', 2500); }
  } catch (e) { toast(String(e.message || e)); }
  wb.busy = false; renderView();
}
function heraldHTML() {
  if (!bloodMoonOn()) return '';
  if (!socialOn()) return '<div class="herald"><b>🌕 The Herald of the Red Moon walks.</b><small class="muted">Sign in to fight it with everyone in the valley.</small></div>';
  loadHerald();
  const W = wb.data;
  if (!W || !W.boss) return '<div class="herald"><small class="muted">Looking for the Herald…</small></div>';
  const B = W.boss, share = Math.max(0, B.hp) / Math.max(1, B.max_hp), c = Math.min(W.courage_max || 12, (W.courage || 0) + (Date.now() - wb.at) / 1000 / (W.courage_secs || 300));
  const me = W.mine ? `You've struck ${plural(W.mine.hits, 'time')} for ${fmtN(W.mine.damage)} (${ordinal(W.mine.place)} of ${W.mine.of}).` : 'Strike 5 times to share the reward.';
  return `<div class="herald"><div class="row between"><b>🌕 ${esc(B.n)}</b><small class="muted">${fmtN(W.fighters || 0)} fighting</small></div>
    <div class="war-bar" role="img" aria-label="${Math.round(share * 100)}% left"><i style="--p:${share.toFixed(3)}"></i></div>
    <small class="muted">${B.status === 'won' ? 'The Herald has fallen! Rewards come when the Blood Moon sets.' : `${fmtN(Math.max(0, B.hp))} of ${fmtN(B.max_hp)} left. ${me} The top 10 become Moonbreakers.`}</small>
    ${B.status === 'active' ? `<div class="row"><button class="btn small sun" data-act="herald-hit" ${wb.busy || c < 1 ? 'disabled' : ''}>Strike · 1 courage</button><small class="muted">${Math.floor(c)} courage</small></div>` : ''}</div>`;
}
