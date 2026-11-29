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
  if (!e || (state.event && state.event.key === e.key)) return;
  state.event = { key: e.key, id: e.def.id, base: eventCounters(), got: [], all: false };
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
    const [a, b] = mine ? missionProgress(m) : [0, m.n], done = got.includes(i), ready = !done && a >= b;
    return `<div class="ev-m${done ? ' done' : ''}"><span>${done ? '✓' : `${fmtN(a)}/${fmtN(b)}`}</span><b>${esc(m.t)}</b>${ready ? `<button class="btn small sun" data-act="event-claim" data-i="${i}">Claim</button>` : ''}</div>`;
  }).join('');
  return `<div class="ev-card${e.blood ? ' blood' : ''}"><div class="row between"><span class="label">${e.blood ? 'Once a year' : 'This weekend'} · ends in ${untilText(e.ends - now())}</span><span class="emo" style="--s:26px">${e.def.i}</span></div>
    <b class="ev-n">${esc(e.def.n)}</b><p class="sub">${esc(e.def.blurb)}</p>${rows}
    <small class="muted">Each mission pays coins and goods${e.blood ? `; all of them, the title "${esc(e.def.title)}"` : '; all three, a bonus'}.</small></div>`;
}
const eventReady = () => { const e = eventMine(); return e ? e.def.missions.filter((m, i) => !state.event.got.includes(i) && missionProgress(m)[0] >= m.n).length : 0; };
